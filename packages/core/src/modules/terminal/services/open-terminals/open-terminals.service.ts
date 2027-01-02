import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { ManagedPty } from "@repo/core/modules/pty/pty.service";
import type { TerminalAggregate } from "@repo/core/modules/terminal/domain/terminal/terminal.aggregate";
import {
  TerminalGoneException,
  TerminalLimitReachedException,
} from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";

export interface TerminalEntry {
  terminal: TerminalAggregate;
  sessionId: string | null;
  taskId: string | null;
  starting: AbortController;
  arrival: PromiseWithResolvers<ManagedPty>;
  pty: ManagedPty | null;
  grace: NodeJS.Timeout | null;
  programEnded: boolean;
  kept: boolean;
  closeOnArrival: PromiseWithResolvers<void> | null;
  closing: Promise<void> | null;
}

export interface AttachableTerminal {
  entry: TerminalEntry;
  pty: ManagedPty;
}

export const GONE_TERMINALS_REMEMBERED = 1024;

const MAX_OPEN_TERMINALS = 64;

@Injectable()
export class OpenTerminalsService {
  private readonly entries = new Map<string, TerminalEntry>();
  private readonly gone = new Set<string>();
  private readonly whenPageGone: (() => void)[] = [];
  private pageIsThere = true;

  public all(): TerminalEntry[] {
    return [...this.entries.values()];
  }

  public onPageGone(then: () => void): void {
    this.whenPageGone.push(then);
  }

  public pageCame(): void {
    this.pageIsThere = true;
  }

  public hasPage(): boolean {
    return this.pageIsThere;
  }

  public leftByPage(): TerminalEntry[] {
    this.pageIsThere = false;
    for (const then of this.whenPageGone) {
      then();
    }
    return this.all();
  }

  public get(terminalId: string): TerminalEntry | null {
    return this.entries.get(terminalId) ?? null;
  }

  public isGone(terminalId: string): boolean {
    return this.gone.has(terminalId);
  }

  public attachable(terminalId: string): AttachableTerminal {
    const entry = this.get(terminalId);
    if (entry === null) {
      throw this.isGone(terminalId)
        ? new TerminalGoneException("the terminal is gone")
        : new ArgumentInvalidException("the terminal is not open");
    }
    if (entry.pty === null) {
      throw new ArgumentInvalidException("the terminal is still opening");
    }
    return { entry, pty: entry.pty };
  }

  public async alreadyRuns(
    sessionId: string,
    { kept }: Pick<TerminalEntry, "kept">,
  ): Promise<boolean> {
    const running = this.running(sessionId);
    if (running !== null) {
      running.kept ||= kept;
      if (await this.arrives(running)) {
        return true;
      }
    }
    await Promise.all(
      this.ofSession(sessionId).flatMap(({ closing }) =>
        closing === null ? [] : [closing],
      ),
    );
    return false;
  }

  public keep(sessionId: string): void {
    const running = this.running(sessionId);
    if (running !== null) {
      running.kept = true;
    }
  }

  private async arrives(entry: TerminalEntry): Promise<boolean> {
    try {
      await entry.arrival.promise;
      return true;
    } catch {
      return false;
    }
  }

  public notStarted(entry: TerminalEntry): void {
    this.entries.delete(entry.terminal.id);
  }

  public renamed(entry: TerminalEntry, terminal: TerminalAggregate): void {
    this.forgotten(entry);
    entry.terminal = terminal;
    this.entries.set(terminal.id, entry);
  }

  public forgotten(entry: TerminalEntry): void {
    const { id } = entry.terminal;
    if (this.entries.get(id) === entry) {
      this.entries.delete(id);
      this.remember(id);
    }
  }

  public requireRoom(): void {
    if (this.entries.size >= MAX_OPEN_TERMINALS) {
      throw new TerminalLimitReachedException(
        `${String(MAX_OPEN_TERMINALS)} terminals are already open`,
      );
    }
  }

  public ofSession(sessionId: string): TerminalEntry[] {
    return [...this.entries.values()].filter(
      (entry) => entry.sessionId === sessionId,
    );
  }

  public running(sessionId: string): TerminalEntry | null {
    return (
      this.ofSession(sessionId).findLast(
        ({ closing, programEnded }) => closing === null && !programEnded,
      ) ?? null
    );
  }

  public unwatched(sessionId: string | null): TerminalEntry | null {
    const held = sessionId === null ? [] : this.ofSession(sessionId);
    return (
      held.find(
        (entry) =>
          entry.terminal.isDetached &&
          entry.closing === null &&
          !entry.programEnded,
      ) ?? null
    );
  }

  public opened(
    terminal: TerminalAggregate,
    sessionId: string | null,
  ): TerminalEntry {
    const arrival = Promise.withResolvers<ManagedPty>();
    arrival.promise.catch(() => null);
    const entry: TerminalEntry = {
      terminal,
      sessionId,
      taskId: null,
      starting: new AbortController(),
      arrival,
      pty: null,
      grace: null,
      programEnded: false,
      kept: false,
      closeOnArrival: null,
      closing: null,
    };
    this.entries.set(terminal.id, entry);
    return entry;
  }

  private remember(terminalId: string): void {
    this.gone.add(terminalId);
    for (const oldest of this.gone) {
      if (this.gone.size <= GONE_TERMINALS_REMEMBERED) {
        break;
      }
      this.gone.delete(oldest);
    }
  }
}

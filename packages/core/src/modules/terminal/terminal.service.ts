import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { TerminalPort } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import {
  type ManagedPty,
  PtyService,
} from "@repo/core/modules/pty/pty.service";
import {
  type SessionExit,
  SessionService,
} from "@repo/core/modules/session/session.service";
import type { AttachTerminalProps } from "@repo/core/modules/terminal/commands/attach-terminal/attach-terminal.command";
import type { CloseTerminalProps } from "@repo/core/modules/terminal/commands/close-terminal/close-terminal.command";
import type { OpenTerminalProps } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";
import type { ResizeTerminalProps } from "@repo/core/modules/terminal/commands/resize-terminal/resize-terminal.command";
import { TerminalAggregate } from "@repo/core/modules/terminal/domain/terminal/terminal.aggregate";
import { TerminalGoneException } from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";
import { OfferedTerminalPortsService } from "@repo/core/modules/terminal/services/offered-terminal-ports/offered-terminal-ports.service";
import {
  type AttachableTerminal,
  OpenTerminalsService,
  type TerminalEntry,
} from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import { TerminalPlaceService } from "@repo/core/modules/terminal/services/terminal-place/terminal-place.service";
import { UNWATCHED_SIZE } from "@repo/core/modules/terminal/terminal.config";

interface StartingTerminal {
  input: OpenTerminalProps;
  port: TerminalPort | null;
  runId: string | null;
}

export interface UnwatchedTerminalInput {
  sessionId: string;
  runId: string | null;
  signal: AbortSignal;
}

interface StartedPty {
  pty: ManagedPty;
  taskId: string | null;
}

export const DEFAULT_TERMINAL_TIMINGS = {
  graceMs: 10_000,
};

export type TerminalTimings = typeof DEFAULT_TERMINAL_TIMINGS;

export const TERMINAL_TIMINGS = Symbol("TERMINAL_TIMINGS");

@Injectable()
export class TerminalService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly terminals: OpenTerminalsService,
    private readonly ptys: PtyService,
    private readonly places: TerminalPlaceService,
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
    private readonly clock: ClockService,
    private readonly offeredPorts: OfferedTerminalPortsService,
    logging: LoggingService,
    @Inject(TERMINAL_TIMINGS) private readonly timings: TerminalTimings,
  ) {
    this.logger = logging.child({ context: "terminal" });
  }

  public offerTerminalPort(terminalId: string, port: TerminalPort): void {
    this.offeredPorts.offer(terminalId, port);
  }

  public async open(input: OpenTerminalProps): Promise<void> {
    const { terminalId } = input;
    const port = this.offeredPorts.take(terminalId);
    if (port === null) {
      throw new ArgumentInvalidException(
        "no port was offered for the terminal",
      );
    }
    if (this.terminals.get(terminalId) !== null) {
      port.close();
      throw new ArgumentInvalidException("the terminal is already open");
    }
    const unwatched = this.terminals.unwatched(input.sessionId);
    if (unwatched !== null) {
      await this.takeOver(unwatched, { input, port });
      return;
    }
    try {
      this.terminals.requireRoom();
    } catch (error) {
      port.close();
      throw error;
    }
    const terminal = TerminalAggregate.open({
      id: terminalId,
      program: input.program,
      at: this.clock.now(),
    });
    await this.startEntry(this.terminals.opened(terminal, input.sessionId), {
      input,
      port,
      runId: null,
    });
  }

  public async startUnwatched({
    sessionId,
    runId,
    signal,
  }: UnwatchedTerminalInput): Promise<void> {
    const held = this.terminals.ofSession(sessionId).at(-1) ?? null;
    if (held?.closing === null && (await this.terminals.arrives(held))) {
      return;
    }
    await held?.closing;
    signal.throwIfAborted();
    this.terminals.requireRoom();
    const terminalId = randomUUID();
    const terminal = TerminalAggregate.openDetached({
      id: terminalId,
      program: "claude",
      at: this.clock.now(),
    });
    const entry = this.terminals.opened(terminal, sessionId);
    const giveUp = (): void => {
      entry.starting.abort(signal.reason);
    };
    signal.addEventListener("abort", giveUp, { once: true });
    try {
      await this.startEntry(entry, {
        input: {
          terminalId,
          program: "claude",
          sessionId,
          taskId: null,
          cwd: null,
          ...UNWATCHED_SIZE,
        },
        port: null,
        runId,
      });
    } finally {
      signal.removeEventListener("abort", giveUp);
    }
  }

  public async stepChanged(sessionId: string): Promise<void> {
    await Promise.all(
      this.terminals.ofSession(sessionId).map(async (entry) => {
        if (this.isLeft(entry) && !(await this.isKeptByStep(entry))) {
          this.startGrace(entry);
        }
      }),
    );
  }

  private async startEntry(
    entry: TerminalEntry,
    { input, port, runId }: StartingTerminal,
  ): Promise<void> {
    const { cols, rows, ...placed } = input;
    const handed = this.portKept(entry, port);
    let started: StartedPty;
    try {
      started = await this.places.startIn(
        { ...placed, signal: entry.starting.signal, runId },
        ({ taskId, ...place }) =>
          this.ptys
            .start({
              ...place,
              terminalId: input.terminalId,
              size: { cols, rows },
              terminalPort: handed(),
              onPortClosed: () => {
                this.detach(entry);
              },
            })
            .then((pty) => ({ pty, taskId })),
      );
    } catch (error) {
      handed();
      port?.close();
      this.stopGrace(entry);
      this.terminals.notStarted(entry);
      entry.closeOnArrival?.resolve();
      entry.arrival.reject(error);
      throw error;
    }
    this.arrived(entry, started);
    if (started.taskId !== null) {
      await this.placeStillGiven(entry, started.taskId);
    }
  }

  private async takeOver(
    entry: TerminalEntry,
    { input, port }: { input: OpenTerminalProps; port: TerminalPort },
  ): Promise<void> {
    const at = this.clock.now();
    this.stopGrace(entry);
    const left = entry.terminal;
    const terminal = TerminalAggregate.open({
      id: input.terminalId,
      program: left.program,
      at,
    });
    this.terminals.renamed(entry, terminal);
    left.close(at);
    const handed = this.portKept(entry, port);
    try {
      const pty = await entry.arrival.promise;
      const attached = handed();
      if (
        attached === null ||
        entry.terminal !== terminal ||
        !terminal.isAttached
      ) {
        throw new TerminalGoneException("the terminal is gone");
      }
      pty.resize({ cols: input.cols, rows: input.rows });
      pty.attach(attached);
    } catch (error) {
      handed();
      port.close();
      throw error;
    }
  }

  private portKept(
    entry: TerminalEntry,
    port: TerminalPort | null,
  ): () => TerminalPort | null {
    const { terminal } = entry;
    return port === null
      ? () => null
      : this.offeredPorts.kept(port, () => {
          if (entry.terminal === terminal) {
            this.detach(entry);
          }
        });
  }

  private async placeStillGiven(
    entry: TerminalEntry,
    taskId: string,
  ): Promise<void> {
    const refusal = await this.places.refusalOf(taskId);
    if (refusal === null) {
      return;
    }
    const terminalId = entry.terminal.id;
    if (refusal.expected) {
      this.logger.info("terminal closed: its task no longer gives it a place", {
        terminalId,
      });
    } else {
      this.logger.error(
        "terminal closed: the place of its task could not be asked again",
        { terminalId, err: refusal.error },
      );
    }
    await this.closeEntry(entry);
    throw refusal.error;
  }

  public attach({ terminalId }: AttachTerminalProps): void {
    const port = this.offeredPorts.take(terminalId);
    if (port === null) {
      throw new ArgumentInvalidException(
        "no port was offered for the terminal",
      );
    }
    let target: AttachableTerminal;
    try {
      target = this.terminals.attachable(terminalId);
      target.entry.terminal.attach(this.clock.now());
    } catch (error) {
      port.close();
      throw error;
    }
    const { entry, pty } = target;
    this.stopGrace(entry);
    pty.attach(port);
    if (entry.programEnded) {
      this.forget(entry);
    }
  }

  public resize({ terminalId, cols, rows }: ResizeTerminalProps): void {
    const pty = this.terminals.get(terminalId)?.pty ?? null;
    if (pty === null) {
      throw new ArgumentInvalidException("the terminal is not open");
    }
    pty.resize({ cols, rows });
  }

  public close({ terminalId }: CloseTerminalProps): Promise<void> {
    const entry = this.terminals.get(terminalId);
    return entry === null ? Promise.resolve() : this.closeEntry(entry);
  }

  public async closeAll(): Promise<void> {
    this.offeredPorts.closeAll();
    await Promise.all(
      this.terminals.all().map((entry) => this.closeEntry(entry)),
    );
  }

  private arrived(entry: TerminalEntry, { pty, taskId }: StartedPty): void {
    entry.pty = pty;
    entry.taskId = taskId;
    entry.arrival.resolve(pty);
    void pty.exited.then((exit) => {
      this.programEnded(entry, exit);
    });
    const waiting = entry.closeOnArrival;
    if (waiting !== null) {
      this.logger.info("terminal closed while it opened", {
        terminalId: entry.terminal.id,
      });
      waiting.resolve(this.beginClose(entry, pty));
    }
  }

  public pageGone(): void {
    this.logger.info(
      "page gone, closing every terminal but those of running flow steps",
    );
    this.offeredPorts.closeAll();
    Promise.all(
      this.terminals.all().map((entry) => this.pageLeft(entry)),
    ).catch((error: unknown) => {
      this.logger.error("terminals could not all be closed", { err: error });
    });
  }

  private async pageLeft(entry: TerminalEntry): Promise<void> {
    if (entry.sessionId !== null && entry.closing === null) {
      this.stopGrace(entry);
      entry.terminal.detach(this.clock.now());
      if ((await this.isKeptByStep(entry)) || !this.isLeft(entry)) {
        return;
      }
    }
    await this.closeEntry(entry);
  }

  private closeEntry(entry: TerminalEntry): Promise<void> {
    if (entry.closing !== null) {
      return entry.closing;
    }
    if (entry.pty === null) {
      entry.starting.abort(
        new TerminalGoneException("the terminal closed before it opened"),
      );
      entry.closeOnArrival = Promise.withResolvers<void>();
      entry.closing = entry.closeOnArrival.promise;
      return entry.closing;
    }
    return this.beginClose(entry, entry.pty);
  }

  private beginClose(entry: TerminalEntry, pty: ManagedPty): Promise<void> {
    entry.terminal.beginClose(this.clock.now());
    this.stopGrace(entry);
    entry.closing = this.reap(entry, pty);
    return entry.closing;
  }

  private async reap(entry: TerminalEntry, pty: ManagedPty): Promise<void> {
    try {
      const outcome = await this.ptys.stop(pty);
      if (outcome === "dead") entry.terminal.closeFoundProgramEnded();
      if (outcome === "unconfirmed") {
        this.logger.warn("terminal program could not be confirmed gone", {
          terminalId: entry.terminal.id,
        });
      }
    } finally {
      this.forget(entry);
    }
  }

  private closeInBackground(entry: TerminalEntry, reason: string): void {
    const terminalId = entry.terminal.id;
    this.logger.info(reason, { terminalId });
    this.closeEntry(entry).catch((error: unknown) => {
      this.logger.error("terminal could not be reaped", {
        terminalId,
        err: error,
      });
    });
  }

  private detach(entry: TerminalEntry): void {
    if (!entry.terminal.isAttached) {
      return;
    }
    entry.terminal.detach(this.clock.now());
    this.startGrace(entry);
  }

  private startGrace(entry: TerminalEntry): void {
    if (!this.isLeft(entry)) {
      return;
    }
    entry.grace = setTimeout(() => {
      entry.grace = null;
      void this.graceEnded(entry);
    }, this.timings.graceMs);
    entry.grace.unref();
  }

  private async graceEnded(entry: TerminalEntry): Promise<void> {
    if (
      entry.sessionId !== null &&
      ((await this.isKeptByStep(entry)) || !this.isLeft(entry))
    ) {
      return;
    }
    this.closeInBackground(
      entry,
      "detached terminal reaped after its grace period",
    );
  }

  private isLeft(entry: TerminalEntry): boolean {
    return (
      entry.terminal.isDetached &&
      entry.closing === null &&
      entry.grace === null
    );
  }

  private async isKeptByStep(entry: TerminalEntry): Promise<boolean> {
    const { sessionId } = entry;
    if (sessionId === null || entry.programEnded) {
      return false;
    }
    try {
      return (await this.flows.stepPlayedBy(sessionId)) !== null;
    } catch (error) {
      this.logger.error("the flow step of a session could not be read", {
        sessionId,
        err: error,
      });
      this.startGrace(entry);
      return true;
    }
  }

  private programEnded(entry: TerminalEntry, exit: SessionExit): void {
    if (entry.sessionId !== null) {
      void this.sessionEnded(entry, { sessionId: entry.sessionId, exit });
    }
    if (entry.terminal.isDetached) {
      entry.programEnded = true;
      this.startGrace(entry);
    } else if (!entry.terminal.isClosing) {
      this.forget(entry);
    }
  }

  private async sessionEnded(
    entry: TerminalEntry,
    { sessionId, exit }: { sessionId: string; exit: SessionExit },
  ): Promise<void> {
    await entry.closing?.catch(() => undefined);
    const kept = entry.terminal.stoppedItsProgram ? null : exit;
    await this.sessions.ended(sessionId, kept).catch((error: unknown) => {
      this.logger.error("the end of a session could not be kept", {
        sessionId,
        err: error,
      });
    });
  }

  private stopGrace(entry: TerminalEntry): void {
    if (entry.grace !== null) {
      clearTimeout(entry.grace);
      entry.grace = null;
    }
  }

  private forget(entry: TerminalEntry): void {
    entry.terminal.close(this.clock.now());
    this.stopGrace(entry);
    this.terminals.forgotten(entry);
  }
}

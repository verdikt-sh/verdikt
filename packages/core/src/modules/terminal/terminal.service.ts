import { homedir } from "node:os";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { TerminalPort } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import {
  type ManagedPty,
  PtyService,
  type StartPtyInput,
} from "@repo/core/modules/pty/pty.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import {
  type SessionExit,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import type { AttachTerminalProps } from "@repo/core/modules/terminal/commands/attach-terminal/attach-terminal.command";
import type { CloseTerminalProps } from "@repo/core/modules/terminal/commands/close-terminal/close-terminal.command";
import type { OpenTerminalProps } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";
import type { PasteIntoSessionProps } from "@repo/core/modules/terminal/commands/paste-into-session/paste-into-session.command";
import type { ResizeTerminalProps } from "@repo/core/modules/terminal/commands/resize-terminal/resize-terminal.command";
import { TerminalAggregate } from "@repo/core/modules/terminal/domain/terminal/terminal.aggregate";
import {
  TerminalGoneException,
  TerminalLimitReachedException,
} from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";
import { OfferedTerminalPortsService } from "@repo/core/modules/terminal/services/offered-terminal-ports/offered-terminal-ports.service";
import { SessionPasteService } from "@repo/core/modules/terminal/services/session-paste/session-paste.service";
import type { TerminalProgram } from "@repo/core/modules/terminal/terminal.config";

interface TerminalEntry {
  terminal: TerminalAggregate;
  sessionId: string | null;
  pty: ManagedPty | null;
  grace: NodeJS.Timeout | null;
  programEnded: boolean;
  closeOnArrival: PromiseWithResolvers<void> | null;
  closing: Promise<void> | null;
}

interface AttachableTerminal {
  entry: TerminalEntry;
  pty: ManagedPty;
}

interface TerminalPlace extends Pick<
  StartPtyInput,
  | "owner"
  | "command"
  | "args"
  | "cwd"
  | "env"
  | "onStatusReport"
  | "onLastScreen"
> {
  taskId: string | null;
}

interface StartedPty {
  pty: ManagedPty;
  taskId: string | null;
}

export const GONE_TERMINALS_REMEMBERED = 1024;

const MAX_OPEN_TERMINALS = 64;

export const DEFAULT_TERMINAL_TIMINGS = {
  graceMs: 10_000,
};

export type TerminalTimings = typeof DEFAULT_TERMINAL_TIMINGS;

export const TERMINAL_TIMINGS = Symbol("TERMINAL_TIMINGS");

const FALLBACK_SHELL = "/bin/zsh";

const PLACE_REFUSALS: ReadonlySet<string> = new Set([
  EXCEPTION_CODES.TASK_OFF,
  EXCEPTION_CODES.SCRIPT_LAUNCH_NOT_PASSED,
]);

const PROGRAM_ARGS: Readonly<Record<TerminalProgram, readonly string[]>> = {
  claude: [],
  shell: ["-l"],
};

@Injectable()
export class TerminalService {
  private readonly terminals = new Map<string, TerminalEntry>();
  private readonly gone = new Set<string>();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly ptys: PtyService,
    private readonly scripts: ScriptService,
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly clock: ClockService,
    private readonly sessionPaste: SessionPasteService,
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
    if (this.terminals.has(terminalId)) {
      port.close();
      throw new ArgumentInvalidException("the terminal is already open");
    }
    if (this.terminals.size >= MAX_OPEN_TERMINALS) {
      port.close();
      throw new TerminalLimitReachedException(
        `${String(MAX_OPEN_TERMINALS)} terminals are already open`,
      );
    }
    const entry: TerminalEntry = {
      terminal: TerminalAggregate.open({
        id: terminalId,
        program: input.program,
        at: this.clock.now(),
      }),
      sessionId: input.sessionId,
      pty: null,
      grace: null,
      programEnded: false,
      closeOnArrival: null,
      closing: null,
    };
    this.terminals.set(terminalId, entry);
    let started: StartedPty;
    try {
      started = await this.startIn(input, ({ taskId, ...place }) =>
        this.ptys
          .start({
            ...place,
            terminalId,
            size: { cols: input.cols, rows: input.rows },
            terminalPort: port,
            onPortClosed: () => {
              this.detach(entry);
            },
          })
          .then((pty) => ({ pty, taskId })),
      );
    } catch (error) {
      port.close();
      this.stopGrace(entry);
      this.terminals.delete(terminalId);
      entry.closeOnArrival?.resolve();
      throw error;
    }
    this.arrived(entry, started.pty);
    if (started.taskId !== null) {
      await this.placeStillGiven(entry, started.taskId);
    }
  }

  private async startIn(
    input: OpenTerminalProps,
    start: (place: TerminalPlace) => Promise<StartedPty>,
  ): Promise<StartedPty> {
    const { program, sessionId } = input;
    if (sessionId === null) {
      return start(await this.placeOf(input));
    }
    if (program !== "claude") {
      throw new ArgumentInvalidException("a session runs only claude");
    }
    const request = { sessionId, folders: this.tasks };
    return this.sessions.start(request, async (session) => {
      const { cwd, env } = await this.scripts.shellPlace(session.taskId);
      return start({
        owner: { kind: "session", id: sessionId },
        command: session.command,
        args: session.args,
        cwd,
        env: { ...env, ...session.env },
        onStatusReport: (report) => {
          this.sessions.reported(sessionId, report);
        },
        onLastScreen: (screen) => {
          void this.sessions.keepScreen(sessionId, screen);
        },
        taskId: session.taskId,
      });
    });
  }

  private async placeStillGiven(
    entry: TerminalEntry,
    taskId: string,
  ): Promise<void> {
    try {
      await this.scripts.shellPlace(taskId);
    } catch (error) {
      const terminalId = entry.terminal.id;
      if (error instanceof ExceptionBase && PLACE_REFUSALS.has(error.code)) {
        this.logger.info(
          "terminal closed: its task no longer gives it a place",
          { terminalId },
        );
      } else {
        this.logger.error(
          "terminal closed: the place of its task could not be asked again",
          { terminalId, err: error },
        );
      }
      await this.closeEntry(entry);
      throw error;
    }
  }

  private async placeOf(input: OpenTerminalProps): Promise<TerminalPlace> {
    const { program, taskId } = input;
    const args = [...PROGRAM_ARGS[program]];
    if (taskId === null) {
      if (program === "shell") {
        throw new ArgumentInvalidException(
          "a shell opens only in the worktree of a task",
        );
      }
      return {
        owner: { kind: "terminal", id: input.terminalId },
        command: program,
        args,
        cwd: input.cwd ?? homedir(),
        taskId: null,
      };
    }
    const { cwd, env } = await this.scripts.shellPlace(taskId);
    return {
      owner: { kind: "worktree", id: taskId },
      command: program === "shell" ? this.shellCommand() : program,
      args,
      cwd,
      env,
      taskId,
    };
  }

  private shellCommand(): string {
    return this.shellEnvironment.agentEnvironment({}).SHELL ?? FALLBACK_SHELL;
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
      target = this.attachable(terminalId);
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

  public pasteIntoSession(props: PasteIntoSessionProps): Promise<void> {
    return this.sessionPaste.paste(props, () =>
      this.livePtyOf(props.sessionId),
    );
  }

  private livePtyOf(sessionId: string): ManagedPty | null {
    for (const entry of this.terminals.values()) {
      if (
        entry.sessionId === sessionId &&
        entry.pty !== null &&
        !entry.programEnded &&
        entry.closing === null
      ) {
        return entry.pty;
      }
    }
    return null;
  }

  public close({ terminalId }: CloseTerminalProps): Promise<void> {
    const entry = this.terminals.get(terminalId) ?? null;
    return entry === null ? Promise.resolve() : this.closeEntry(entry);
  }

  public async closeAll(): Promise<void> {
    this.offeredPorts.closeAll();
    await Promise.all(
      [...this.terminals.values()].map((entry) => this.closeEntry(entry)),
    );
  }

  private arrived(entry: TerminalEntry, pty: ManagedPty): void {
    entry.pty = pty;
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
    this.logger.info("page gone, closing every terminal");
    this.closeAll().catch((error: unknown) => {
      this.logger.error("terminals could not all be closed", { err: error });
    });
  }

  private attachable(terminalId: string): AttachableTerminal {
    const entry = this.terminals.get(terminalId) ?? null;
    if (entry === null) {
      throw this.gone.has(terminalId)
        ? new TerminalGoneException("the terminal is gone")
        : new ArgumentInvalidException("the terminal is not open");
    }
    if (entry.pty === null) {
      throw new ArgumentInvalidException("the terminal is still opening");
    }
    entry.terminal.attach(this.clock.now());
    return { entry, pty: entry.pty };
  }

  private closeEntry(entry: TerminalEntry): Promise<void> {
    if (entry.closing !== null) {
      return entry.closing;
    }
    if (entry.pty === null) {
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
    entry.grace = setTimeout(() => {
      entry.grace = null;
      this.closeInBackground(
        entry,
        "detached terminal reaped after its grace period",
      );
    }, this.timings.graceMs);
    entry.grace.unref();
  }

  private programEnded(entry: TerminalEntry, exit: SessionExit): void {
    if (entry.sessionId !== null) {
      void this.sessionEnded(entry, { sessionId: entry.sessionId, exit });
    }
    if (entry.terminal.isDetached) {
      entry.programEnded = true;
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
    const terminalId = entry.terminal.id;
    if (this.terminals.get(terminalId) === entry) {
      this.terminals.delete(terminalId);
      this.gone.add(terminalId);
      for (const oldest of this.gone) {
        if (this.gone.size <= GONE_TERMINALS_REMEMBERED) {
          break;
        }
        this.gone.delete(oldest);
      }
    }
  }
}

import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { FlowRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-changed.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  type UnwatchedTerminalInput,
  TerminalService,
} from "@repo/core/modules/terminal/terminal.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

type StepPlace = "ready" | "none" | "worktree-failed";

interface StepWait {
  taskId: string;
  signal: AbortSignal;
}

const NOT_STARTED = "The session of this step could not start.";
const NO_WORKTREE =
  "The session of this step could not start: the worktree of its task could not be made.";

const REASONS: ReadonlyMap<string, string> = new Map<string, string>([
  [
    EXCEPTION_CODES.TERMINAL_LIMIT_REACHED,
    "The session of this step could not start: too many terminals are open.",
  ],
  [
    EXCEPTION_CODES.SESSION_ALREADY_RUNNING,
    "Another session of this conversation is still open. Turn it off, then retry.",
  ],
  [
    EXCEPTION_CODES.AGENT_MODEL_NOT_LISTED,
    "The session of this step could not start: {agent} no longer offers its model.",
  ],
  [
    EXCEPTION_CODES.AGENT_MISSING,
    "The session of this step could not start: {agent} is not installed.",
  ],
  [
    EXCEPTION_CODES.AGENT_NOT_SET_UP,
    "The session of this step could not start: this version of Verdikt does not have its agent.",
  ],
  [
    EXCEPTION_CODES.SESSION_SKILL_FILE_MISSING,
    "The session of this step could not start: its skill has no SKILL.md to read.",
  ],
  [
    EXCEPTION_CODES.SCRIPT_WORKTREE_NOT_READY,
    "The session of this step could not start: its worktree is gone.",
  ],
]);

const TURNED_OFF: ReadonlySet<string> = new Set<string>([
  EXCEPTION_CODES.SESSION_OFF,
  EXCEPTION_CODES.TASK_OFF,
  EXCEPTION_CODES.TERMINAL_GONE,
]);

function codeOf(error: unknown): string {
  return error instanceof ExceptionBase ? error.code : "";
}

function reasonOf(error: unknown): string {
  const agent =
    error instanceof ExceptionBase ? error.metadata?.agent : undefined;
  return (REASONS.get(codeOf(error)) ?? NOT_STARTED).replace(
    "{agent}",
    typeof agent === "string" ? agent : "its agent",
  );
}

@EventsHandler(FlowRunChangedEvent)
@Injectable()
export class StepTerminalService
  implements IEventHandler<FlowRunChangedEvent>, OnModuleDestroy
{
  private readonly starts = new Map<string, AbortController>();
  private readonly logger: LoggerPort;
  private leaving = false;

  public constructor(
    private readonly terminals: TerminalService,
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
    private readonly scripts: ScriptService,
    private readonly worktrees: WorktreeService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "terminal" });
  }

  public onModuleDestroy(): void {
    this.leaving = true;
    for (const start of this.starts.values()) {
      start.abort();
    }
  }

  public async handle({ sessionId }: FlowRunChangedEvent): Promise<void> {
    try {
      await this.terminals.stepChanged(sessionId);
      await this.changed(sessionId);
    } catch (error) {
      this.logger.error("a flow step could not be given its terminal", {
        sessionId,
        err: error,
      });
    }
  }

  private async changed(sessionId: string): Promise<void> {
    const running = this.starts.get(sessionId) ?? null;
    if (running !== null) {
      if ((await this.flows.stepPlayedBy(sessionId)) === null) {
        running.abort();
      }
      return;
    }
    if (this.leaving || this.flows.isQuitting()) {
      return;
    }
    const start = new AbortController();
    this.starts.set(sessionId, start);
    try {
      await this.started(sessionId, start.signal);
    } finally {
      this.starts.delete(sessionId);
    }
  }

  private async started(sessionId: string, signal: AbortSignal): Promise<void> {
    const step = await this.flows.stepPlayedBy(sessionId);
    if (step === null) {
      return;
    }
    const { runId, taskId, seq } = step;
    try {
      while (await this.awaitsStart(sessionId)) {
        const place = await this.placeOf({ taskId, signal });
        if (place === "worktree-failed") {
          await this.flows.stepFailed({
            runId,
            seq,
            reason: NO_WORKTREE,
            err: null,
          });
          return;
        }
        if (place === "none") {
          await this.turnedOff(sessionId, signal);
          return;
        }
        if (await this.opened({ sessionId, runId, signal })) {
          return;
        }
      }
      if ((await this.sessions.firstStartOf(sessionId)) === "turned-off") {
        await this.turnedOff(sessionId, signal);
      }
    } catch (error) {
      if (signal.aborted || this.runsAlready(sessionId, error)) {
        return;
      }
      if (TURNED_OFF.has(codeOf(error))) {
        await this.turnedOff(sessionId, signal);
        return;
      }
      if (codeOf(error) === EXCEPTION_CODES.FLOW_START_NOT_TRUSTED) {
        this.logger.warn(
          "a flow step waits for its MCP server to be approved",
          { runId, sessionId, err: error },
        );
        return;
      }
      await this.flows.stepFailed({
        runId,
        seq,
        reason: reasonOf(error),
        err: error,
      });
    }
  }

  private async awaitsStart(sessionId: string): Promise<boolean> {
    return (await this.sessions.firstStartOf(sessionId)) === "awaited";
  }

  private runsAlready(sessionId: string, error: unknown): boolean {
    return (
      codeOf(error) === EXCEPTION_CODES.SESSION_ALREADY_RUNNING &&
      this.sessions.isLive(sessionId)
    );
  }

  private async turnedOff(
    sessionId: string,
    signal: AbortSignal,
  ): Promise<void> {
    if (!signal.aborted) {
      await this.flows.sessionTurnedOff(sessionId);
    }
  }

  private async opened(step: UnwatchedTerminalInput): Promise<boolean> {
    if (!(await this.awaitsStart(step.sessionId))) {
      return false;
    }
    if (this.flows.isQuitting()) {
      return true;
    }
    step.signal.throwIfAborted();
    try {
      await this.terminals.startUnwatched(step);
      return true;
    } catch (error) {
      if (codeOf(error) === EXCEPTION_CODES.SCRIPT_LAUNCH_NOT_PASSED) {
        return false;
      }
      throw error;
    }
  }

  private async placeOf({ taskId, signal }: StepWait): Promise<StepPlace> {
    const settled = await this.worktrees.settled(taskId, signal);
    if (settled === null) {
      return "none";
    }
    if (settled.kind === "failed") {
      return "worktree-failed";
    }
    const passed = new AbortController();
    try {
      const end = await this.scripts.launchEnded(taskId, {
        signal: AbortSignal.any([signal, passed.signal]),
        start: async () => {
          if (await this.launchPassed(taskId)) {
            passed.abort();
          }
        },
      });
      return end === "off" ? "none" : "ready";
    } catch (error) {
      if (passed.signal.aborted && !signal.aborted) {
        return "ready";
      }
      throw error;
    }
  }

  private async launchPassed(taskId: string): Promise<boolean> {
    try {
      await this.scripts.shellPlace({ taskId, laneId: null });
      return true;
    } catch (error) {
      if (codeOf(error) === EXCEPTION_CODES.SCRIPT_LAUNCH_NOT_PASSED) {
        return false;
      }
      throw error;
    }
  }
}

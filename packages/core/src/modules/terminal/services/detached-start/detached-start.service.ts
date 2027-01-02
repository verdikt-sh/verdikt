import { setTimeout as pause } from "node:timers/promises";

import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  codeOf,
  LaunchWaitService,
} from "@repo/core/modules/terminal/services/launch-wait/launch-wait.service";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";

export type DetachedStartOutcome =
  | { kind: "started" }
  | { kind: "played-by-flow" }
  | { kind: "off" }
  | { kind: "worktree-failed" }
  | { kind: "failed"; code: string };

export interface AskedStart {
  sessionId: string;
  taskId: string;
  kept: boolean;
}

interface HeldStart {
  controller: AbortController;
  kept: boolean;
  outcome: Promise<DetachedStartOutcome>;
}

const TURNED_OFF: ReadonlySet<string> = new Set<string>([
  EXCEPTION_CODES.SESSION_OFF,
  EXCEPTION_CODES.TASK_OFF,
  EXCEPTION_CODES.TERMINAL_GONE,
]);

const OUTCOMES_KEPT = 256;

const TASK_TURNS_ON = { looks: 20, everyMs: 100 };

@Injectable()
export class DetachedStartService implements OnModuleInit, OnModuleDestroy {
  private readonly starts = new Map<string, HeldStart>();
  private readonly outcomes = new Map<string, DetachedStartOutcome>();
  private readonly logger: LoggerPort;
  private leaving = false;

  public constructor(
    private readonly terminals: TerminalService,
    private readonly open: OpenTerminalsService,
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
    private readonly launches: LaunchWaitService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "terminal" });
  }

  public onModuleInit(): void {
    this.open.onPageGone(() => {
      this.pageGone();
    });
  }

  public onModuleDestroy(): void {
    this.leaving = true;
    for (const { controller } of this.starts.values()) {
      controller.abort();
    }
  }

  public ask({ kept, ...asked }: AskedStart): void {
    const { sessionId } = asked;
    if (this.leaving || (!kept && !this.open.hasPage())) {
      return;
    }
    const held = this.starts.get(sessionId) ?? null;
    if (held !== null) {
      if (kept) {
        held.kept = true;
        this.open.keep(sessionId);
      }
      return;
    }
    this.outcomes.delete(sessionId);
    const controller = new AbortController();
    const outcome = this.started(asked, controller.signal).then((settled) => {
      if (this.starts.get(sessionId)?.controller === controller) {
        this.starts.delete(sessionId);
        this.keep(sessionId, settled);
      }
      return settled;
    });
    this.starts.set(sessionId, { controller, kept, outcome });
  }

  public settled(sessionId: string): Promise<DetachedStartOutcome | null> {
    return (
      this.starts.get(sessionId)?.outcome ??
      Promise.resolve(this.outcomes.get(sessionId) ?? null)
    );
  }

  private async started(
    { sessionId, taskId }: Omit<AskedStart, "kept">,
    signal: AbortSignal,
  ): Promise<DetachedStartOutcome> {
    let looks = 0;
    try {
      for (;;) {
        if ((await this.flows.stepPlayedBy(sessionId)) !== null) {
          return { kind: "played-by-flow" };
        }
        const place = await this.launches.placeOf({ taskId, signal });
        if (place === "worktree-failed") {
          return { kind: place };
        }
        if (place === "none") {
          looks += 1;
          if (looks > TASK_TURNS_ON.looks || !(await this.isOn(sessionId))) {
            return { kind: "off" };
          }
          await pause(TASK_TURNS_ON.everyMs, null, { signal });
          continue;
        }
        if (this.flows.isQuitting()) {
          return { kind: "off" };
        }
        if (await this.opened(sessionId, signal)) {
          return { kind: "started" };
        }
      }
    } catch (error) {
      return this.refused(sessionId, { error, signal });
    }
  }

  private async isOn(sessionId: string): Promise<boolean> {
    try {
      await this.sessions.taskToStart(sessionId);
      return true;
    } catch (error) {
      if (codeOf(error) === EXCEPTION_CODES.SESSION_OFF) {
        return false;
      }
      throw error;
    }
  }

  private async opened(
    sessionId: string,
    signal: AbortSignal,
  ): Promise<boolean> {
    signal.throwIfAborted();
    try {
      await this.terminals.startUnwatched({
        sessionId,
        runId: null,
        kept: this.starts.get(sessionId)?.kept ?? false,
        signal,
      });
      return true;
    } catch (error) {
      if (codeOf(error) === EXCEPTION_CODES.SCRIPT_LAUNCH_NOT_PASSED) {
        return false;
      }
      throw error;
    }
  }

  private refused(
    sessionId: string,
    { error, signal }: { error: unknown; signal: AbortSignal },
  ): DetachedStartOutcome {
    const code = codeOf(error);
    if (signal.aborted || TURNED_OFF.has(code)) {
      return { kind: "off" };
    }
    if (
      code === EXCEPTION_CODES.SESSION_ALREADY_RUNNING &&
      this.sessions.isLive(sessionId)
    ) {
      return { kind: "started" };
    }
    this.logger.error("a session could not be started with no window", {
      sessionId,
      err: error,
    });
    return { kind: "failed", code };
  }

  private pageGone(): void {
    for (const [sessionId, { controller, kept }] of this.starts) {
      if (!kept) {
        this.starts.delete(sessionId);
        controller.abort();
      }
    }
  }

  private keep(sessionId: string, outcome: DetachedStartOutcome): void {
    this.outcomes.set(sessionId, outcome);
    for (const oldest of this.outcomes.keys()) {
      if (this.outcomes.size <= OUTCOMES_KEPT) {
        break;
      }
      this.outcomes.delete(oldest);
    }
  }
}

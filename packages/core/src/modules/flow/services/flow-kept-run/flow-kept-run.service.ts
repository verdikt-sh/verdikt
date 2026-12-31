import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { FlowRunInterruptionService } from "@repo/core/modules/flow/services/flow-run-interruption/flow-run-interruption.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

export interface ScriptAttempt {
  runId: string;
  seq: number;
  attempt: number;
}

export type ScriptBegan = (script: ScriptAttempt) => Promise<boolean>;

interface KeptRun {
  taskId: string;
  isTaskOn: boolean;
}

const RIGHT_AFTER_KEEP_MS = 5000;

@Injectable()
export class FlowKeptRunService implements OnModuleDestroy {
  private readonly logger: LoggerPort;
  private readonly left = new Map<string, KeptRun>();
  private scriptBegan: ScriptBegan = () => Promise.resolve(true);

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly interruptions: FlowRunInterruptionService,
    private readonly queue: FlowRunQueueService,
    private readonly turns: FlowTaskTurnService,
    private readonly subFlows: SubFlowDomainService,
    private readonly tools: ToolService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async onModuleDestroy(): Promise<void> {
    try {
      const runs = await this.runs.unfinished();
      await Promise.all(
        runs.map(({ id }) => this.queue.queued(id, () => this.cut(id))),
      );
    } catch (error) {
      this.logger.error(
        "the steps cut right after a kept variant stay interrupted",
        { err: error },
      );
    }
  }

  public tellsBegunScriptsWith(began: ScriptBegan): void {
    this.scriptBegan = began;
  }

  public async leadsOn(run: FlowRunAggregate): Promise<boolean> {
    const isTaskOn = !run.isPaused() && (await this.turns.isOn(run.taskId));
    const isLeft =
      run.variantRequest()?.kind === "keeping" ||
      (isTaskOn && (await this.neverWentOn(run)));
    if (isLeft) {
      this.left.set(run.id, { taskId: run.taskId, isTaskOn });
    }
    return isLeft;
  }

  public isLeft(runId: string): boolean {
    return this.left.has(runId);
  }

  public taskIds(): string[] {
    return [...this.left.values()].flatMap(({ taskId, isTaskOn }) =>
      isTaskOn ? [taskId] : [],
    );
  }

  public async goOn(): Promise<void> {
    const left = [...this.left];
    this.left.clear();
    await Promise.all(
      left.map(([runId, kept]) =>
        this.wentOn(runId, kept).catch((error: unknown) =>
          this.interrupted(runId, error),
        ),
      ),
    );
  }

  private async cut(runId: string): Promise<void> {
    const run = await this.runs.getById(runId);
    const [seq = null] = run?.liveSeqs() ?? [];
    const kind =
      seq === null ? null : (run?.path().snapshotStep(seq)?.kind ?? null);
    if (
      run?.status !== "running" ||
      run.isPaused() ||
      run.variantRequest() !== null ||
      seq === null ||
      kind === "flow" ||
      kind === "tool" ||
      !(await this.isRightAfterKeep(run)) ||
      !(await this.turns.isOn(run.taskId)) ||
      !(await this.began(run, seq))
    ) {
      return;
    }
    const again = run.opensAttemptAfterQuit({
      seq,
      sessionId: this.scriptSteps.sessionFor(run, seq),
      laneSessionIds: [],
      at: this.clock.now(),
    });
    if (again) {
      await this.runs.save(run);
    }
  }

  private async isRightAfterKeep(run: FlowRunAggregate): Promise<boolean> {
    const keptAt = await this.variantKeptAt(run);
    return (
      keptAt !== null &&
      this.clock.now().getTime() - keptAt.getTime() < RIGHT_AFTER_KEEP_MS
    );
  }

  private async wentOn(
    runId: string,
    { taskId, isTaskOn }: KeptRun,
  ): Promise<void> {
    if (isTaskOn) {
      await this.turns.turnOn(taskId);
    }
    await this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null) {
        return;
      }
      if (run.variantRequest() !== null) {
        this.notice.variantRequested(run);
        return;
      }
      for (const seq of run.liveSeqs()) {
        const step = run.stepAt(seq);
        if (step !== null) {
          await this.started(run, step);
        }
      }
    });
  }

  private async started(
    run: FlowRunAggregate,
    step: StepRunEntity,
  ): Promise<void> {
    const { seq, sessionId } = step;
    if (sessionId === null) {
      this.notice.scriptStarted(run, seq);
    } else if ((await this.sessions.titleOf(sessionId)) === null) {
      await this.scriptSteps.opened(run, {
        from: run.sessionFrom(seq),
        next: step,
        at: this.clock.now(),
      });
    } else {
      await this.sessions.turn(sessionId, "on");
      this.notice.changed(run, sessionId);
    }
  }

  private async interrupted(runId: string, error: unknown): Promise<void> {
    this.logger.error("a flow run a kept variant leads on could not go on", {
      runId,
      err: error,
    });
    await this.queue
      .queued(runId, async () => {
        const run = await this.runs.getById(runId);
        if (run?.variantRequest() === null && run.interrupt(this.clock.now())) {
          await this.runs.save(run);
          this.notice.runChanged(run);
          this.interruptions.interrupted(run, "quit");
        }
      })
      .catch((failed: unknown) => {
        this.logger.error("an unfinished run stays as the app left it", {
          runId,
          err: failed,
        });
      });
  }

  private async neverWentOn(run: FlowRunAggregate): Promise<boolean> {
    if (run.status !== "running" || (await this.variantKeptAt(run)) === null) {
      return false;
    }
    const request = run.variantRequest();
    if (request !== null) {
      return request.kind === "starting";
    }
    const live = run.liveSeqs();
    for (const seq of live) {
      if (
        run.stepAt(seq)?.isIn("running") !== true ||
        (await this.began(run, seq))
      ) {
        return false;
      }
    }
    return live.length > 0;
  }

  private async variantKeptAt(run: FlowRunAggregate): Promise<Date | null> {
    const parent = run.parent();
    const above =
      parent === null ? null : await this.runs.getById(parent.runId);
    return above === null ? this.lastKeptIn([run]) : this.variantKeptAt(above);
  }

  private async lastKeptIn(
    runs: readonly FlowRunAggregate[],
  ): Promise<Date | null> {
    if (runs.length === 0) {
      return null;
    }
    const below = await this.lastKeptIn(
      await this.runs.childrenOf(runs.map(({ id }) => id)),
    );
    return [below, ...runs.map((run) => run.variantKeptAt())].reduce(
      (last, at) => (last === null || (at !== null && at > last) ? at : last),
      null,
    );
  }

  private async began(run: FlowRunAggregate, seq: number): Promise<boolean> {
    const step = run.stepAt(seq);
    const sessionId = step?.sessionId ?? null;
    if (sessionId !== null) {
      return (
        (await this.sessions.titleOf(sessionId)) !== null &&
        (await this.sessions.firstStartOf(sessionId)) === "none"
      );
    }
    const kind = run.path().snapshotStep(seq)?.kind;
    if (kind === "flow") {
      const child = this.subFlows.childOf(
        { runId: run.id, step },
        await this.runs.childrenOf([run.id]),
      );
      return child !== null && !child.isOver();
    }
    const attempt = { runId: run.id, seq, attempt: step?.attempt ?? 0 };
    if (kind === "tool") {
      return this.tools.stepBegan(attempt);
    }
    return kind !== "script" || (await this.scriptBegan(attempt));
  }
}

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import {
  FLOW_STOP_TIMINGS,
  type FlowStopTimings,
} from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.config";
import { FlowRunStopService } from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.service";
import { SubFlowService } from "@repo/core/modules/flow/services/sub-flow/sub-flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";

export interface PutRunsAwayOptions {
  resumed: boolean;
  signal: AbortSignal;
}

export interface UnfinishedRunNeeds {
  runIds: string[];
  state: string[];
}

@Injectable()
export class FlowRunArchiveService {
  readonly #recovered = Promise.withResolvers<void>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly queue: FlowRunQueueService,
    private readonly notice: FlowRunNoticeService,
    private readonly stops: FlowRunStopService,
    private readonly subFlows: SubFlowService,
    private readonly children: SubFlowDomainService,
    private readonly variantSteps: VariantStepDomainService,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    @Inject(FLOW_STOP_TIMINGS) private readonly timings: FlowStopTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public recovered(): void {
    this.#recovered.resolve();
  }

  public putAway(
    taskId: string,
    { resumed, signal }: PutRunsAwayOptions,
  ): Promise<boolean> {
    return this.inTime({ taskId, signal }, async (late) => {
      await this.#recovered.promise;
      if (resumed) {
        await this.interrupted(taskId, late);
      } else {
        await this.queue.startsIn(taskId, () => Promise.resolve());
        await this.settled(taskId, late);
      }
      const gone = await Promise.all(
        (await this.unfinishedOf(taskId)).map((run) =>
          this.stops.scriptsEnded(run),
        ),
      );
      return gone.every(Boolean);
    });
  }

  public bringBack(taskId: string, signal: AbortSignal): Promise<boolean> {
    return this.inTime({ taskId, signal }, async (late) => {
      await this.#recovered.promise;
      for (const { id } of await this.unfinishedOf(taskId)) {
        await this.queue.queued(id, async () => {
          const run = late.aborted ? null : await this.runs.getById(id);
          if (run !== null) {
            await this.subFlows.resumedOnFlowStep(run);
            this.notice.variantRequested(run);
          }
        });
      }
      await this.settled(taskId, late);
      return true;
    });
  }

  public async needsOf(taskId: string): Promise<UnfinishedRunNeeds> {
    const runs = await this.unfinishedOf(taskId);
    const state = runs.flatMap((run) =>
      run.snapshot.steps.flatMap(
        (step) => this.variantSteps.variantStepOf(step)?.state ?? [],
      ),
    );
    return { runIds: runs.map(({ id }) => id), state: [...new Set(state)] };
  }

  public async reopens(sessionId: string): Promise<boolean> {
    return (
      (await this.runs.bySessionId(sessionId)) === null ||
      ((await this.sessions.firstStartOf(sessionId)) === "none" &&
        (await this.sessions.canContinue(sessionId)))
    );
  }

  private async unfinishedOf(taskId: string): Promise<FlowRunAggregate[]> {
    return (await this.runs.unfinished()).filter(
      (run) => run.taskId === taskId,
    );
  }

  private async inTime(
    { taskId, signal }: { taskId: string; signal: AbortSignal },
    work: (late: AbortSignal) => Promise<boolean>,
  ): Promise<boolean> {
    const late = AbortSignal.any([
      signal,
      AbortSignal.timeout(this.timings.putAwayWaitMs),
    ]);
    const gaveUp = Promise.withResolvers<boolean>();
    const giveUp = (): void => {
      this.logger.warn("a flow run of a task is still under way", { taskId });
      gaveUp.resolve(false);
    };
    if (late.aborted) {
      giveUp();
    } else {
      late.addEventListener("abort", giveUp, { once: true });
    }
    try {
      return await Promise.race([work(late), gaveUp.promise]);
    } finally {
      late.removeEventListener("abort", giveUp);
    }
  }

  private async settled(taskId: string, late: AbortSignal): Promise<void> {
    for (;;) {
      const moved = this.notice.nextChange();
      if (late.aborted || !(await this.interrupted(taskId, late))) {
        return;
      }
      await moved;
    }
  }

  private async interrupted(
    taskId: string,
    late: AbortSignal,
  ): Promise<boolean> {
    const moving = await Promise.all(
      (await this.unfinishedOf(taskId)).map(({ id }) =>
        this.queue.queued(id, () =>
          late.aborted ? Promise.resolve(false) : this.interruptedNow(id),
        ),
      ),
    );
    return moving.some(Boolean);
  }

  private async interruptedNow(runId: string): Promise<boolean> {
    const run = await this.runs.getById(runId);
    if (run === null || run.isOver()) {
      return false;
    }
    if (run.variantRequest() !== null) {
      return true;
    }
    const flowSeq = run
      .liveSeqs()
      .find((seq) => run.path().snapshotStep(seq)?.kind === "flow");
    if (flowSeq !== undefined) {
      return (
        run.waitsOnChild(flowSeq) && !(await this.childPlays(run, flowSeq))
      );
    }
    await this.stepsInterrupted(run);
    return false;
  }

  private async childPlays(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<boolean> {
    const child = this.children.childOf(
      { runId: run.id, step: run.stepAt(seq) },
      await this.runs.childrenOf([run.id]),
    );
    return child !== null && !child.isOver();
  }

  private async stepsInterrupted(run: FlowRunAggregate): Promise<void> {
    const at = this.clock.now();
    const live = run.liveSeqs();
    const working = live.filter((seq) => run.worksAt(seq));
    const [first] = working;
    if (first === undefined) {
      return;
    }
    const sessionIds: string[] = [];
    for (const seq of working) {
      const sessionId = run.stepAt(seq)?.sessionId ?? null;
      if (sessionId === null) {
        continue;
      }
      if ((await this.sessions.titleOf(sessionId)) === null) {
        run.losesSessionAt(seq, at);
      } else {
        sessionIds.push(sessionId);
      }
    }
    run.interruptAt(first, at);
    await this.runs.save(run);
    this.notice.runChanged(run);
    await Promise.all(sessionIds.map((id) => this.sessions.turn(id, "off")));
  }
}

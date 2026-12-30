import { Inject, Injectable } from "@nestjs/common";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { FlowKeptRunService } from "@repo/core/modules/flow/services/flow-kept-run/flow-kept-run.service";
import { FlowRunInterruptionService } from "@repo/core/modules/flow/services/flow-run-interruption/flow-run-interruption.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import {
  FlowStepFailureService,
  type StepFailure,
} from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import { SubFlowService } from "@repo/core/modules/flow/services/sub-flow/sub-flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";

const NOT_PICKED_UP =
  "This step could not be picked up after Verdikt restarted.";

const LANE_GONE = "This lane was no longer running after Verdikt restarted.";

@Injectable()
export class FlowRunRecoveryService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    private readonly subFlows: SubFlowService,
    private readonly queue: FlowRunQueueService,
    private readonly notice: FlowRunNoticeService,
    private readonly interruptions: FlowRunInterruptionService,
    private readonly failures: FlowStepFailureService,
    private readonly keptRuns: FlowKeptRunService,
    private readonly checkpoints: CheckpointService,
    private readonly turns: FlowTaskTurnService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async unfinished(): Promise<string[]> {
    try {
      return (await this.runs.unfinished()).map(({ id }) => id);
    } catch (error) {
      this.logger.error("the unfinished runs stay as the app left them", {
        err: error,
      });
      return [];
    }
  }

  public async unfinishedTaskIds(): Promise<string[]> {
    return (await this.runs.unfinished()).map(({ taskId }) => taskId);
  }

  public async forgetRunsOf(taskId: string): Promise<void> {
    for (const run of await this.runs.ofTasks([taskId])) {
      await this.runs.delete(run);
    }
    await this.checkpoints.drop(taskId);
  }

  public async recovered(runId: string): Promise<void> {
    try {
      if (await this.isAway(runId)) {
        return;
      }
      const failed = await this.queue.queued(runId, () => this.pickedUp(runId));
      for (const failure of failed) {
        await this.failures.failed(failure);
      }
      await this.askedAgain(runId);
    } catch (error) {
      this.logger.error("an unfinished run stays as the app left it", {
        runId,
        err: error,
      });
    }
  }

  private async isAway(runId: string): Promise<boolean> {
    const run = await this.runs.getById(runId);
    return run !== null && (await this.turns.isAway(run.taskId));
  }

  private async pickedUp(runId: string): Promise<StepFailure[]> {
    const run = await this.runs.getById(runId);
    if (run === null) {
      return [];
    }
    if (run.variantRequest() !== null) {
      await this.keptRuns.leadsOn(run);
      return [];
    }
    try {
      if (await this.neverLaunched(run)) {
        await this.runs.delete(run);
        return [];
      }
      if (await this.subFlows.stoppedWithParent(run)) {
        return [];
      }
      if (await this.keptRuns.leadsOn(run)) {
        return [];
      }
      const { status } = run;
      await this.repaired(run);
      await this.subFlows.resumedOnFlowStep(run);
      const failed = await this.interrupted(run);
      if (status === "running" && run.status === "interrupted") {
        this.interruptions.interrupted(run, "quit");
      }
      return failed;
    } catch (error) {
      return run.liveSeqs().map((seq) => ({
        runId,
        seq,
        reason: NOT_PICKED_UP,
        err: error,
      }));
    }
  }

  private async neverLaunched(run: FlowRunAggregate): Promise<boolean> {
    const [head, ...rest] = run.steps;
    const sessionId = head?.sessionId ?? null;
    return (
      run.parent() === null &&
      sessionId !== null &&
      rest.length === 0 &&
      !this.wasPlayed(head) &&
      (await this.sessions.titleOf(sessionId)) === null
    );
  }

  private wasPlayed(step: StepRunEntity | undefined): boolean {
    return step !== undefined && (step.attempt > 0 || step.answer !== null);
  }

  private async askedAgain(runId: string): Promise<void> {
    const run = await this.runs.getById(runId);
    if (run !== null && !this.keptRuns.isLeft(runId)) {
      this.notice.variantRequested(run);
      this.notice.askOpenedAgain(run);
    }
  }

  private async repaired(run: FlowRunAggregate): Promise<void> {
    const lanes = run.runningLanes();
    const current = run.currentStep();
    const at = this.clock.now();
    if (lanes.length > 0) {
      const lost = await this.withNoSession(run, lanes);
      if (run.laneSessionsNotCreated(lost, at)) {
        await this.runs.save(run);
      }
    } else if (
      current !== null &&
      (current.seq > 0 || run.parent() !== null) &&
      (await this.withNoSession(run, [current])).length > 0 &&
      run.sessionNotCreated(current.seq, at)
    ) {
      await this.runs.save(run);
    }
  }

  private async interrupted(run: FlowRunAggregate): Promise<StepFailure[]> {
    const live = run.liveSeqs();
    const gone = live.filter((seq) => this.isGone(run, seq));
    if (run.status !== "running" || gone.length === 0) {
      return [];
    }
    if (gone.length < live.length) {
      return gone
        .filter((seq) => run.stepAt(seq)?.isIn("running") === true)
        .map((seq) => ({ runId: run.id, seq, reason: LANE_GONE, err: null }));
    }
    const at = this.clock.now();
    for (const seq of live) {
      const sessionId = run.stepAt(seq)?.sessionId ?? null;
      if (
        sessionId !== null &&
        (await this.sessions.titleOf(sessionId)) === null
      ) {
        run.losesSessionAt(seq, at);
      }
    }
    if (run.interrupt(at)) {
      await this.runs.save(run);
      this.notice.runChanged(run);
    }
    return [];
  }

  private async withNoSession(
    run: FlowRunAggregate,
    steps: readonly StepRunEntity[],
  ): Promise<number[]> {
    const lost: number[] = [];
    for (const { seq, sessionId } of steps) {
      const playsInSession =
        runsInSession(run.path().snapshotStep(seq)) ||
        run.resolvesAt(seq) !== null;
      if (
        playsInSession &&
        (sessionId === null ||
          (await this.sessions.titleOf(sessionId)) === null)
      ) {
        lost.push(seq);
      }
    }
    return lost;
  }

  private isGone(run: FlowRunAggregate, seq: number): boolean {
    const sessionId = run.stepAt(seq)?.sessionId ?? null;
    const kind = run.path().snapshotStep(seq)?.kind;
    return sessionId === null
      ? run.isLaneAt(seq) || kind === "script" || kind === "tool"
      : !this.sessions.isLive(sessionId);
  }
}

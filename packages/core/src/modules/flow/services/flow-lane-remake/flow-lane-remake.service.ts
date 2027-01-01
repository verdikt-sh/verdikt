import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { LanesToRemake } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  LaneFailure,
  LanesToMake,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const NOT_MADE = "The worktree of this lane could not be made.";

export type LaneMaker = (lanes: LanesToMake) => Promise<LaneFailure[]>;

@Injectable()
export class FlowLaneRemakeService {
  private readonly logger: LoggerPort;
  private readonly making = new KeyedQueue();
  private make: LaneMaker = () => Promise.resolve([]);

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly worktrees: WorktreeService,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly sessions: SessionService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly turns: FlowTaskTurnService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public makesLanesWith(make: LaneMaker): void {
    this.make = make;
  }

  public async dueFor(
    run: FlowRunAggregate,
    steps: readonly StepRunEntity[],
  ): Promise<LanesToRemake | null> {
    const due = run.lanesToRemake(steps.map(({ seq }) => seq));
    const lanes = due === null ? [] : await this.withNoWorktree(due);
    return due === null || lanes.length === 0 ? null : { ...due, lanes };
  }

  public async remade(due: LanesToRemake): Promise<void> {
    const { runId, taskId } = due;
    const failed = await this.making.run(runId, () => this.made(due));
    const taken = await this.queue.queued(runId, () => this.taken(due, failed));
    if (!taken) {
      const seqs = due.lanes.map(({ seq }) => seq);
      await this.worktrees.removeLanesOfSteps({ taskId, runId, seqs });
    }
  }

  private async withNoWorktree({
    taskId,
    runId,
    lanes,
  }: LanesToRemake): Promise<LanesToRemake["lanes"]> {
    const places = await Promise.all(
      lanes.map(({ seq }) => this.worktrees.laneAt({ taskId, runId, seq })),
    );
    return lanes.filter((_, index) => places[index] === null);
  }

  private async made(due: LanesToRemake): Promise<LaneFailure[]> {
    try {
      const lanes = await this.withNoWorktree(due);
      return lanes.length === 0 ? [] : await this.make({ ...due, lanes });
    } catch (error) {
      this.logger.error("the worktrees of retried lanes could not be made", {
        runId: due.runId,
        seq: due.seq,
        err: error,
      });
      return due.lanes.map(({ index }) => ({ index, reason: NOT_MADE }));
    }
  }

  private async taken(
    due: LanesToRemake,
    failed: readonly LaneFailure[],
  ): Promise<boolean> {
    const run = await this.runs.getById(due.runId);
    if (run === null || run.isOver() || run.currentPlay()?.seq !== due.seq) {
      return false;
    }
    if (this.sessions.isQuitting()) {
      return true;
    }
    const at = this.clock.now();
    const isOn = await this.turns.isOn(run.taskId);
    const waiting = run.lanesHaveWorktree(
      due.lanes.map(({ seq, attempt }) => ({
        seq,
        attempt,
        sessionId: isOn ? this.scriptSteps.sessionFor(run, seq) : null,
      })),
      at,
    );
    if (!isOn) {
      run.laneSessionsNotCreated(
        waiting.map(({ seq }) => seq),
        at,
      );
    }
    await this.runs.save(run);
    const from = run.sessionFrom();
    for (const next of isOn ? waiting : []) {
      const index = next.item?.index ?? null;
      const reason = failed.find((one) => one.index === index)?.reason ?? null;
      await (reason === null
        ? this.scriptSteps.opened(run, { from, next, at })
        : this.scriptSteps.startFailed(run, { seq: next.seq, reason, at }));
    }
    this.notice.runChanged(run);
    return true;
  }
}

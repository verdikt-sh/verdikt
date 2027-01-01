import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  LANE_WORKTREE_REPOSITORY,
  type LaneWorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { LaneWorktreeReadyEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-ready.event";
import { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import type {
  LaneOutcome,
  LanePlace,
  LaneAddInput,
  LaneStep,
  LaneSteps,
  LaneTeardown,
  RunIsOver,
} from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.types";
import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";
import { LaneRemovalService } from "@repo/core/modules/worktree/services/lane-removal/lane-removal.service";

const KEPT = { work: "kept", repoRoot: null } as const;
const KEPT_BEFORE = "Git kept the worktree this lane had before.";
const NOT_FILLED =
  "The files of the task could not be put in the lane worktree.";
const NO_TASK_WORKTREE = "The task has no worktree to start a lane from.";

@Injectable()
export class LaneWorktreeService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(LANE_WORKTREE_REPOSITORY)
    private readonly lanes: LaneWorktreeRepositoryPort,
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    private readonly git: GitService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly removal: LaneRemovalService,
    private readonly laneFolders: LaneFolderDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public add(requests: readonly LaneAddInput[]): Promise<LaneOutcome[]> {
    return Promise.all(requests.map((request) => this.added(request)));
  }

  public async remove(
    laneIds: readonly string[],
    repoRoot: string | null,
  ): Promise<void> {
    for (const laneId of laneIds) {
      const lane = await this.lanes.getById(laneId);
      if (lane !== null) {
        await this.removal.removedEach([lane], {
          work: "discarded",
          repoRoot,
        });
      }
    }
  }

  public async removeOfSteps({
    taskId,
    runId,
    seqs,
  }: LaneSteps): Promise<void> {
    const lanes = (await this.lanes.ofTask(taskId)).filter(
      (lane) => lane.runId === runId && seqs.includes(lane.seq),
    );
    await this.removal.removedEach(lanes, KEPT);
  }

  public ofTask(taskId: string): Promise<LanePlace[]> {
    return this.ofTasks([taskId]);
  }

  public async ofTasks(taskIds: readonly string[]): Promise<LanePlace[]> {
    const lanes = await this.lanes.ofTasks(taskIds);
    return lanes.map((lane) => lane.place());
  }

  public async at({ taskId, runId, seq }: LaneStep): Promise<LanePlace | null> {
    const lanes = await this.lanes.ofTask(taskId);
    return (
      lanes
        .find(
          (lane) =>
            lane.runId === runId && lane.seq === seq && lane.status === "ready",
        )
        ?.place() ?? null
    );
  }

  public async clearInterrupted(): Promise<void> {
    const left = (await this.lanes.findAll()).filter(
      (lane) => lane.status === "creating",
    );
    await this.removal.removedEach(left, {
      work: "discarded",
      repoRoot: null,
    });
  }

  public async removeLeft(isOver: RunIsOver): Promise<void> {
    for (const lane of await this.lanes.findAll()) {
      try {
        if (lane.isLeaving() || (await isOver(lane.runId))) {
          await this.removal.removedEach([lane], KEPT);
        }
      } catch (error) {
        this.logger.error("a lane worktree left behind stays", {
          laneId: lane.id,
          runId: lane.runId,
          err: error,
        });
      }
    }
  }

  public tearsDownWith(teardown: LaneTeardown): void {
    this.removal.tearsDownWith(teardown);
  }

  private async added(request: LaneAddInput): Promise<LaneOutcome> {
    const { taskId, runId, parentSeq, seq, name, commit, state } = request;
    const kept = await this.keptBefore({ taskId, runId, seq });
    if (kept !== null) {
      return { place: kept.place(), failure: KEPT_BEFORE };
    }
    const task = await this.worktrees.getById(taskId);
    const root = task?.isReady() === true ? task.path : null;
    const lane = LaneWorktreeAggregate.start({
      id: randomUUID(),
      taskId,
      runId,
      parentSeq,
      seq,
      name,
      path: this.laneFolders.laneFolderOf({
        taskWorktree: root ?? taskId,
        runId,
        name,
      }),
      state,
      at: this.clock.now(),
    });
    await this.lanes.save(lane);
    const made =
      root !== null &&
      (await this.git.addDetachedWorktree({ root, path: lane.path, commit }));
    const notMade =
      root === null
        ? NO_TASK_WORKTREE
        : `Git could not add the lane worktree at ${commit}.`;
    const failure = made ? await this.filled(lane, request) : notMade;
    if (failure === null) {
      lane.ready(this.clock.now());
    } else if (
      made ||
      (root !== null && (await this.removal.isLeftBy(lane, root)))
    ) {
      lane.leaves(this.clock.now());
    } else {
      lane.fail(failure, this.clock.now());
    }
    await this.lanes.save(lane);
    if (failure === null) {
      this.events.publish(
        new LaneWorktreeReadyEvent(lane.id, taskId, runId, seq, lane.path),
      );
    }
    return { place: lane.place(), failure };
  }

  private async filled(
    lane: LaneWorktreeAggregate,
    { fill }: LaneAddInput,
  ): Promise<string | null> {
    try {
      return (await fill?.(lane.place())) ?? null;
    } catch (error) {
      this.logger.error("a lane worktree could not be filled", {
        laneId: lane.id,
        runId: lane.runId,
        err: error,
      });
      return NOT_FILLED;
    }
  }

  private async keptBefore(
    step: LaneStep,
  ): Promise<LaneWorktreeAggregate | null> {
    for (const lane of await this.lanes.ofTask(step.taskId)) {
      if (
        lane.runId === step.runId &&
        lane.seq === step.seq &&
        !(await this.removal.removed(lane, KEPT))
      ) {
        return lane;
      }
    }
    return null;
  }
}

import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  LANE_WORKTREE_REPOSITORY,
  type LaneWorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { LaneWorktreeReadyEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-ready.event";
import { LaneWorktreeRemovedEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-removed.event";
import { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import type {
  LaneOutcome,
  LanePlace,
  LaneRequest,
  LaneRun,
  LaneStep,
  LaneSteps,
  LaneTeardown,
} from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.types";
import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";

const KEPT_BEFORE = "Git kept the worktree this lane had before.";
const NO_TASK_WORKTREE = "The task has no worktree to start a lane from.";
const INTERRUPTED = "The host stopped while the lane worktree was being made.";

@Injectable()
export class LaneWorktreeService {
  private readonly logger: LoggerPort;
  private teardown: LaneTeardown | null = null;

  public constructor(
    @Inject(LANE_WORKTREE_REPOSITORY)
    private readonly lanes: LaneWorktreeRepositoryPort,
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    private readonly git: GitService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly processes: ProcessService,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly laneFolders: LaneFolderDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public add(requests: readonly LaneRequest[]): Promise<LaneOutcome[]> {
    return Promise.all(requests.map((request) => this.added(request)));
  }

  public async remove(laneIds: readonly string[]): Promise<void> {
    for (const laneId of laneIds) {
      const lane = await this.lanes.getById(laneId);
      if (lane !== null) {
        await this.removed(lane);
      }
    }
  }

  public removeOfRun({ taskId, runId }: LaneRun): Promise<void> {
    return this.removedWhere(taskId, (lane) => lane.runId === runId);
  }

  public removeOfSteps({ taskId, runId, seqs }: LaneSteps): Promise<void> {
    return this.removedWhere(
      taskId,
      (lane) => lane.runId === runId && seqs.includes(lane.seq),
    );
  }

  public async ofTask(taskId: string): Promise<LanePlace[]> {
    const lanes = await this.lanes.ofTask(taskId);
    return lanes.map((lane) => lane.place());
  }

  public async at({ taskId, runId, seq }: LaneStep): Promise<LanePlace | null> {
    const lanes = await this.lanes.ofTask(taskId);
    return (
      lanes.find((lane) => lane.runId === runId && lane.seq === seq)?.place() ??
      null
    );
  }

  public async clearInterrupted(): Promise<void> {
    const left = (await this.lanes.findAll()).filter(
      (lane) => lane.status === "creating",
    );
    for (const lane of left) {
      if (!(await this.removed(lane))) {
        lane.fail(INTERRUPTED, this.clock.now());
        await this.lanes.save(lane);
      }
    }
  }

  public tearsDownWith(teardown: LaneTeardown): void {
    this.teardown = teardown;
  }

  private async removedWhere(
    taskId: string,
    matches: (lane: LaneWorktreeAggregate) => boolean,
  ): Promise<void> {
    for (const lane of (await this.lanes.ofTask(taskId)).filter(matches)) {
      await this.removed(lane);
    }
  }

  private async added(request: LaneRequest): Promise<LaneOutcome> {
    const { taskId, runId, seq, name, commit } = request;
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
      seq,
      name,
      path: this.laneFolders.laneFolderOf({
        taskWorktree: root ?? taskId,
        runId,
        name,
      }),
      at: this.clock.now(),
    });
    await this.lanes.save(lane);
    const done =
      root !== null &&
      (await this.git.addDetachedWorktree({ root, path: lane.path, commit }));
    if (done) {
      lane.ready(this.clock.now());
    } else {
      lane.fail(
        root === null
          ? NO_TASK_WORKTREE
          : `Git could not add the lane worktree at ${commit}.`,
        this.clock.now(),
      );
    }
    await this.lanes.save(lane);
    if (done) {
      this.events.publish(
        new LaneWorktreeReadyEvent(lane.id, taskId, runId, seq, lane.path),
      );
    }
    return { place: lane.place(), failure: lane.failure };
  }

  private async keptBefore(
    step: LaneStep,
  ): Promise<LaneWorktreeAggregate | null> {
    for (const lane of await this.lanes.ofTask(step.taskId)) {
      if (
        lane.runId === step.runId &&
        lane.seq === step.seq &&
        !(await this.removed(lane))
      ) {
        return lane;
      }
    }
    return null;
  }

  private async removed(lane: LaneWorktreeAggregate): Promise<boolean> {
    await this.teardown?.(lane.place()).catch((error: unknown) => {
      this.logger.warn("a lane's teardown failed", {
        laneId: lane.id,
        err: error,
      });
    });
    await this.processes.reapOwner({ kind: "lane-worktree", id: lane.id });
    const task = await this.worktrees.getById(lane.taskId);
    const removal = await this.git.removeWorktree({
      root: task?.path ?? lane.path,
      path: lane.path,
      force: "even-locked",
    });
    if (removal !== "removed" && removal !== "not-registered") {
      this.logger.warn("git kept a lane worktree", {
        laneId: lane.id,
        removal,
      });
      return false;
    }
    if (
      removal === "not-registered" &&
      !(await this.folderRemoved(lane, task?.path ?? null))
    ) {
      return false;
    }
    await this.lanes.delete(lane);
    this.events.publish(
      new LaneWorktreeRemovedEvent(lane.id, lane.taskId, lane.runId),
    );
    return true;
  }

  private async folderRemoved(
    lane: LaneWorktreeAggregate,
    taskWorktree: string | null,
  ): Promise<boolean> {
    if (!isAbsolute(lane.path)) {
      return true;
    }
    const removal =
      taskWorktree === null
        ? "refused"
        : await this.disk.removeLaneFolder({ taskWorktree, path: lane.path });
    if (removal !== "removed") {
      this.logger.warn("the folder of a lane worktree stayed", {
        laneId: lane.id,
        removal,
      });
    }
    return removal === "removed";
  }
}

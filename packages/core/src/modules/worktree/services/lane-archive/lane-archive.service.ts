import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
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
import type { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import type { LanesCleared } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.types";
import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";
import { LaneRemovalService } from "@repo/core/modules/worktree/services/lane-removal/lane-removal.service";
import { LaneWorktreeService } from "@repo/core/modules/worktree/services/lane-worktree/lane-worktree.service";

interface KeptLane {
  head: string;
  files: string;
}

@Injectable()
export class LaneArchiveService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(LANE_WORKTREE_REPOSITORY)
    private readonly lanes: LaneWorktreeRepositoryPort,
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly git: GitService,
    private readonly laneWorktrees: LaneWorktreeService,
    private readonly removal: LaneRemovalService,
    private readonly laneFolders: LaneFolderDomainService,
    private readonly events: EventBus,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async clear({
    taskId,
    runIds,
    repoRoot,
  }: LanesCleared): Promise<boolean> {
    const lanes = await this.lanes.ofTask(taskId);
    const kept = lanes.filter(({ runId }) => runIds.includes(runId));
    for (const lane of kept) {
      if (
        !(await this.isAway(lane, repoRoot)) &&
        lane.status === "ready" &&
        (await this.removal.holdsWork(lane))
      ) {
        return false;
      }
    }
    await this.laneWorktrees.remove(
      (await this.notAway(taskId)).map(({ id }) => id),
      repoRoot,
    );
    return (await this.notAway(taskId)).length === 0;
  }

  public async bringBack(taskId: string): Promise<boolean> {
    const root = (await this.worktrees.getById(taskId))?.path ?? null;
    if (root === null) {
      return true;
    }
    for (const lane of await this.lanes.ofTask(taskId)) {
      if (lane.isPutAway() && !(await this.back(lane, root))) {
        this.logger.error("a lane worktree put away could not come back", {
          laneId: lane.id,
          runId: lane.runId,
        });
        return false;
      }
    }
    return true;
  }

  private async notAway(taskId: string): Promise<LaneWorktreeAggregate[]> {
    return (await this.lanes.ofTask(taskId)).filter(
      (lane) => !lane.isPutAway(),
    );
  }

  private async isAway(
    lane: LaneWorktreeAggregate,
    repoRoot: string,
  ): Promise<boolean> {
    if (lane.isPutAway()) {
      return true;
    }
    if (lane.status !== "ready") {
      return false;
    }
    if (await this.removal.holdsWork(lane)) {
      await this.removal.removedEach([lane], { work: "put-away", repoRoot });
      if ((await this.lanes.getById(lane.id))?.isPutAway() === true) {
        return true;
      }
      if (await this.removal.holdsWork(lane)) {
        return false;
      }
    }
    if ((await this.keptOf(lane, repoRoot)) === null) {
      return false;
    }
    const task = await this.worktrees.getById(lane.taskId);
    if (task !== null) {
      await this.disk.removeLaneFolder({
        taskWorktree: task.path,
        path: lane.path,
      });
    }
    lane.putAway(this.clock.now());
    await this.lanes.save(lane);
    return true;
  }

  private async keptOf(
    { id: laneId, taskId }: LaneWorktreeAggregate,
    root: string,
  ): Promise<KeptLane | null> {
    const [head, files] = await Promise.all(
      [
        this.laneFolders.awayHeadRefOf({ laneId, taskId }),
        this.laneFolders.lastLeftRefOf({ laneId, taskId }),
      ].map((revision) => this.git.commitOf({ root, revision })),
    );
    return typeof head === "string" && typeof files === "string"
      ? { head, files }
      : null;
  }

  private async back(
    lane: LaneWorktreeAggregate,
    root: string,
  ): Promise<boolean> {
    const { id: laneId, taskId, runId, seq, path } = lane;
    const kept = await this.keptOf(lane, root);
    if (kept === null) {
      return false;
    }
    const { head, files } = kept;
    if ((await this.disk.presence(path)) !== "missing") {
      await this.git.removeWorktree({ root, path, force: "even-locked" });
      await this.disk.removeLaneFolder({ taskWorktree: root, path });
    }
    const made =
      (await this.git.addDetachedWorktree({ root, path, commit: head })) &&
      (await this.git.writeTree({ root: path, from: head, to: files }));
    if (!made) {
      return false;
    }
    lane.comesBack(this.clock.now());
    await this.lanes.save(lane);
    this.events.publish(
      new LaneWorktreeReadyEvent(laneId, taskId, runId, seq, path),
    );
    return true;
  }
}

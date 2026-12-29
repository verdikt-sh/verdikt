import { isAbsolute } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type GitRemoval,
  GitService,
} from "@repo/core/modules/git/git.service";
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
import { LaneWorktreeRemovedEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-removed.event";
import type { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import type { LaneTeardown } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.types";
import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";

export type LaneWork = "kept" | "discarded" | "put-away";

type LaneEnd = "gone" | "held" | "stays";

type LaneFolderState = "whole" | "broken" | "missing" | "unknown";

const GIT_MARKER = ".git";
const GIT_MARKER_MAX_BYTES = 8192;
const LANE_OWNER = "lane-worktree";
const READERS = ["git", "worktree-files", "variant-clone"] as const;

interface LaneRoots {
  root: string;
  taskWorktree: string | null;
}

interface LaneKept {
  folder: LaneFolderState;
  work: LaneWork;
}

interface LaneRemovalInput {
  work: LaneWork;
  repoRoot: string | null;
}

@Injectable()
export class LaneRemovalService {
  private readonly logger: LoggerPort;
  private readonly queue = new KeyedQueue();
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

  public tearsDownWith(teardown: LaneTeardown): void {
    this.teardown = teardown;
  }

  public async removedEach(
    lanes: readonly LaneWorktreeAggregate[],
    input: LaneRemovalInput,
  ): Promise<void> {
    for (const lane of lanes) {
      if (await this.removed(lane, input)) {
        for (const folder of this.laneFolders.foldersAbove(lane)) {
          await this.disk.removeFolderIfEmpty(folder);
        }
      }
    }
  }

  public async holdsWork(lane: LaneWorktreeAggregate): Promise<boolean> {
    const state = await this.folderStateOf(lane);
    return state === "whole" || state === "unknown";
  }

  public async isLeftBy(
    lane: LaneWorktreeAggregate,
    root: string,
  ): Promise<boolean> {
    if ((await this.sharing(lane)).length > 0) {
      return false;
    }
    const folders = await this.foldersOf(lane);
    const listed = await this.git.worktrees(root);
    return (
      listed === null || listed.some((entry) => folders.includes(entry.path))
    );
  }

  public removed(
    { id, path }: LaneWorktreeAggregate,
    input: LaneRemovalInput,
  ): Promise<boolean> {
    return this.queue.run(path, async () => {
      const lane = await this.lanes.getById(id);
      return lane === null || this.removedNow(lane, input);
    });
  }

  private async removedNow(
    lane: LaneWorktreeAggregate,
    input: LaneRemovalInput,
  ): Promise<boolean> {
    const folders = await this.foldersOf(lane);
    try {
      const end = await this.endOf(lane, { ...input, folders });
      if (
        end === "gone" ||
        (end === "stays" &&
          input.work === "discarded" &&
          (await this.isOutOfGit(lane, { ...input, folders })))
      ) {
        await this.forgotten(lane, input.work);
        return true;
      }
    } catch (error) {
      this.logger.error("a lane worktree could not be removed", {
        laneId: lane.id,
        runId: lane.runId,
        err: error,
      });
    } finally {
      this.processes.openFolders(folders);
    }
    if (input.work === "put-away") {
      return false;
    }
    lane.leaves(this.clock.now());
    await this.lanes.save(lane);
    return false;
  }

  private async endOf(
    lane: LaneWorktreeAggregate,
    {
      work,
      repoRoot,
      folders,
    }: LaneRemovalInput & { folders: readonly string[] },
  ): Promise<LaneEnd> {
    if (!lane.hasFolder() || !isAbsolute(lane.path)) {
      return "gone";
    }
    if (!this.laneFolders.isLaneFolder(lane)) {
      return this.stays(lane, "its folder is not one Verdikt makes for lanes");
    }
    const sharing = await this.sharing(lane);
    if (sharing.length > 0 && lane.status === "creating") {
      return "gone";
    }
    if (sharing.length > 0 && work !== "discarded") {
      return this.stays(lane, "another lane holds its folder");
    }
    await this.processes.whenReady();
    const apart = [...READERS, LANE_OWNER] as const;
    if (!(await this.processes.closeFolders({ folders, apart }))) {
      return this.held(lane);
    }
    await this.tornDown([lane, ...sharing]);
    if (!(await this.processes.closeFolders({ folders, apart: READERS }))) {
      return this.held(lane);
    }
    const roots = await this.rootsOf(lane, repoRoot);
    if (
      work !== "discarded" &&
      !(await this.workKept(lane, {
        ...roots,
        work,
        folder: await this.folderStateOf(lane),
      }))
    ) {
      return this.stays(lane, "its changes were not kept");
    }
    if (!(await this.processes.closeFolders({ folders, apart: READERS }))) {
      return this.held(lane);
    }
    const folder = await this.folderStateOf(lane);
    const removal = await this.takenFromGit(lane, { ...roots, folder });
    if (removal !== "removed" && removal !== "not-registered") {
      return this.stays(lane, `git answered ${removal}`);
    }
    return removal === "removed" ||
      folder === "missing" ||
      (await this.folderRemoved(lane, roots.taskWorktree))
      ? "gone"
      : "stays";
  }

  private async tornDown(
    lanes: readonly LaneWorktreeAggregate[],
  ): Promise<void> {
    for (const lane of lanes) {
      await this.teardown?.(lane.place()).catch((error: unknown) => {
        this.logger.warn("a lane's teardown failed", {
          laneId: lane.id,
          runId: lane.runId,
          err: error,
        });
      });
      await this.processes.reapOwner({ kind: LANE_OWNER, id: lane.id });
    }
  }

  private async isOutOfGit(
    lane: LaneWorktreeAggregate,
    {
      repoRoot,
      folders,
    }: { repoRoot: string | null; folders: readonly string[] },
  ): Promise<boolean> {
    const { root, taskWorktree } = await this.rootsOf(lane, repoRoot);
    const listed = await this.git.worktrees(root);
    if (
      listed === null ||
      listed.some((entry) => folders.includes(entry.path))
    ) {
      return false;
    }
    await this.folderRemoved(lane, taskWorktree);
    return true;
  }

  private async forgotten(
    lane: LaneWorktreeAggregate,
    work: LaneWork,
  ): Promise<void> {
    const sharing =
      work === "discarded" && lane.hasFolder() && lane.status !== "creating"
        ? await this.sharing(lane)
        : [];
    for (const gone of [lane, ...sharing]) {
      if (work === "put-away") {
        gone.putAway(this.clock.now());
        await this.lanes.save(gone);
      } else {
        await this.lanes.delete(gone);
      }
      this.events.publish(
        new LaneWorktreeRemovedEvent(gone.id, gone.taskId, gone.runId),
      );
    }
  }

  private stays(lane: LaneWorktreeAggregate, reason: string): "stays" {
    this.logger.warn("a lane worktree stays", {
      laneId: lane.id,
      runId: lane.runId,
      reason,
    });
    return "stays";
  }

  private held(lane: LaneWorktreeAggregate): "held" {
    this.stays(lane, "a process works in it");
    return "held";
  }

  private async sharing(
    lane: LaneWorktreeAggregate,
  ): Promise<LaneWorktreeAggregate[]> {
    return (await this.lanes.findAll()).filter(
      (other) =>
        other.id !== lane.id && other.path === lane.path && other.hasFolder(),
    );
  }

  private async folderStateOf(
    lane: LaneWorktreeAggregate,
  ): Promise<LaneFolderState> {
    const [folder, marker] = await Promise.all([
      this.disk.presence(lane.path),
      this.disk.presence(`${lane.path}/${GIT_MARKER}`),
    ]);
    if (folder !== "present") {
      return folder;
    }
    return marker === "missing" || (await this.isCutOff(lane))
      ? "broken"
      : "whole";
  }

  private async isCutOff({ path }: LaneWorktreeAggregate): Promise<boolean> {
    const link = await this.disk.readFile({
      worktree: path,
      path: GIT_MARKER,
      maxBytes: GIT_MARKER_MAX_BYTES,
      sniffBytes: 0,
    });
    const folder =
      link === null
        ? null
        : this.laneFolders.gitFolderOf(
            path,
            new TextDecoder().decode(link.bytes),
          );
    return folder !== null && (await this.disk.presence(folder)) === "missing";
  }

  private async rootsOf(
    lane: LaneWorktreeAggregate,
    repoRoot: string | null,
  ): Promise<LaneRoots> {
    const taskWorktree =
      (await this.worktrees.getById(lane.taskId))?.path ?? null;
    const there =
      taskWorktree !== null &&
      (await this.disk.presence(taskWorktree)) !== "missing";
    return {
      root: there ? taskWorktree : (repoRoot ?? lane.path),
      taskWorktree,
    };
  }

  private async foldersOf(lane: LaneWorktreeAggregate): Promise<string[]> {
    const real = await this.disk.realPath(lane.path);
    return [...new Set([lane.path, real ?? lane.path])];
  }

  private async workKept(
    lane: LaneWorktreeAggregate,
    { root, folder, work }: LaneRoots & LaneKept,
  ): Promise<boolean> {
    if (lane.status === "creating") {
      return true;
    }
    const last = this.laneFolders.lastLeftRefOf({
      laneId: lane.id,
      taskId: lane.taskId,
    });
    if (folder === "broken") {
      return (
        (await this.disk.removeFolderIfEmpty(lane.path)) ||
        (await this.git.commitOf({ root, revision: last })) !== null
      );
    }
    if (folder === "missing") {
      return root !== lane.path;
    }
    const head = await this.git.head(lane.path);
    if (head === null || folder === "unknown") {
      return false;
    }
    const ref = this.laneFolders.leftRefOf({
      laneId: lane.id,
      taskId: lane.taskId,
      head,
    });
    const before = await this.git.commitOf({ root, revision: ref });
    const commit = await this.git.snapshot({
      root: lane.path,
      parent: before ?? head,
      message: `Verdikt lane left: ${lane.name}`,
      whole: { ignored: await this.ignoredKept(lane) },
      fromIndex: true,
    });
    return (
      commit !== null &&
      (await this.git.setRef({ root, ref, commit })) &&
      (await this.git.setRef({ root, ref: last, commit })) &&
      (work !== "put-away" ||
        this.git.setRef({
          root,
          ref: this.laneFolders.awayHeadRefOf({
            laneId: lane.id,
            taskId: lane.taskId,
          }),
          commit: head,
        }))
    );
  }

  private async ignoredKept(lane: LaneWorktreeAggregate): Promise<string[]> {
    const paths = this.laneFolders.ignoredKeptOf(lane.state);
    const presences = await Promise.all(
      paths.map((path) => this.disk.presence(`${lane.path}/${path}`)),
    );
    return paths.filter((_, index) => presences[index] !== "missing");
  }

  private async takenFromGit(
    lane: LaneWorktreeAggregate,
    { root, taskWorktree, folder }: LaneRoots & { folder: LaneFolderState },
  ): Promise<GitRemoval> {
    const input = { root, path: lane.path, force: "even-locked" } as const;
    if (folder === "missing" && root === lane.path) {
      return "not-registered";
    }
    const removal = await this.git.removeWorktree(input);
    if (removal === "failed" && folder === "missing") {
      return "not-registered";
    }
    return removal === "failed" &&
      folder === "broken" &&
      (await this.folderRemoved(lane, taskWorktree))
      ? this.git.removeWorktree(input)
      : removal;
  }

  private async folderRemoved(
    lane: LaneWorktreeAggregate,
    taskWorktree: string | null,
  ): Promise<boolean> {
    const removal =
      taskWorktree === null
        ? "refused"
        : await this.disk.removeLaneFolder({ taskWorktree, path: lane.path });
    if (removal !== "removed") {
      this.logger.warn("the folder of a lane worktree stayed", {
        laneId: lane.id,
        runId: lane.runId,
        path: lane.path,
        removal,
      });
    }
    return removal === "removed";
  }
}

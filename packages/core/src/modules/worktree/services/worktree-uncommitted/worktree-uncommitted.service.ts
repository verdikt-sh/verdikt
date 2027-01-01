import { dirname } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";
import {
  ARCHIVED_REFS,
  REPLACED_REFS,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

export interface UncommittedConflict {
  paths: string[];
  commit: string;
}

export type UncommittedPutBack =
  | { kind: "put-back"; conflict: UncommittedConflict | null }
  | { kind: "failed" };

export interface TaskAndState {
  taskId: string;
  state: readonly string[];
}

export interface UncommittedCopyInput {
  taskId: string;
  repoRoot: string;
}

export interface UndoWriteInput {
  taskId: string;
  wrote: string;
}

const FAILED = { kind: "failed" } as const;

const NOTHING_THERE = { kind: "put-back", conflict: null } as const;

interface UncommittedPlace {
  taskId: string;
  root: string;
  ref: string;
  head: string;
  state: readonly string[];
}

@Injectable()
export class WorktreeUncommittedService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly git: GitService,
    private readonly line: WorktreeLineService,
    private readonly laneFolders: LaneFolderDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async keep(input: TaskAndState): Promise<boolean> {
    const kept = await this.inLine(input, async (place) => {
      if (place === null) {
        return NOTHING_THERE;
      }
      const before = await this.applied(place, { overwrites: false });
      if (before === "left") {
        return NOTHING_THERE;
      }
      return before.kind === "put-back" && (await this.copied(place))
        ? NOTHING_THERE
        : FAILED;
    });
    return kept.kind === "put-back";
  }

  public putBack(input: TaskAndState): Promise<UncommittedPutBack> {
    return this.inLine(input, async (place) => {
      if (place === null) {
        return FAILED;
      }
      const applied = await this.applied(place, { overwrites: true });
      return applied === "left" ? FAILED : applied;
    });
  }

  public undoWrite({
    taskId,
    wrote,
  }: UndoWriteInput): Promise<UncommittedPutBack> {
    return this.inLine({ taskId, state: [] }, async (place) =>
      place === null ? FAILED : this.undone(place, wrote),
    );
  }

  public copyOf({
    taskId,
    repoRoot,
  }: UncommittedCopyInput): Promise<string | null> {
    return this.git.commitOf({
      root: repoRoot,
      revision: `${ARCHIVED_REFS}/${taskId}`,
    });
  }

  private async undone(
    place: UncommittedPlace,
    wrote: string,
  ): Promise<UncommittedPutBack> {
    const { root, head } = place;
    const before = await this.git.commitOf({ root, revision: `${wrote}^` });
    const onDisk = await this.git.snapshot({
      root,
      parent: head,
      message: "verdikt: the files of a task before a write is undone",
      fromIndex: true,
    });
    const writes =
      before === null
        ? null
        : await this.git.changesBetween({ root, from: before, to: wrote });
    if (before === null || onDisk === null || writes === null) {
      return FAILED;
    }
    const paths = writes.map(({ path }) => path);
    const tree = await this.git.takePaths({
      root,
      tree: onDisk,
      from: before,
      paths,
    });
    const differs =
      tree === null
        ? null
        : await this.git.changesBetween({ root, from: onDisk, to: tree });
    if (tree === null || differs === null) {
      return FAILED;
    }
    if (differs.length === 0) {
      return NOTHING_THERE;
    }
    const conflict = await this.setAside(place, {
      onDisk,
      kept: before,
      paths,
    });
    return conflict !== null &&
      (await this.git.writeTree({ root, from: onDisk, to: tree }))
      ? { kind: "put-back", conflict }
      : FAILED;
  }

  private async copied(place: UncommittedPlace): Promise<boolean> {
    const { root, ref, head } = place;
    const commit = await this.snapshotOf(place);
    if (commit === null) {
      return false;
    }
    const changes = await this.git.changesBetween({
      root,
      from: head,
      to: commit,
    });
    return (
      changes !== null &&
      (changes.length === 0 || this.git.setRef({ root, ref, commit }))
    );
  }

  private async snapshotOf({
    root,
    head,
    state,
  }: UncommittedPlace): Promise<string | null> {
    const paths = this.laneFolders.archivedKeptOf(state);
    const presences = await Promise.all(
      paths.map((path) => this.disk.presence(`${root}/${path}`)),
    );
    return this.git.snapshot({
      root,
      parent: head,
      message: "verdikt: uncommitted files of an archived task",
      whole: {
        ignored: paths.filter((_, index) => presences[index] !== "missing"),
      },
      fromIndex: true,
    });
  }

  private async applied(
    place: UncommittedPlace,
    { overwrites }: { overwrites: boolean },
  ): Promise<UncommittedPutBack | "left"> {
    const { root, ref } = place;
    const kept = await this.git.commitOf({ root, revision: ref });
    if (kept === null) {
      return NOTHING_THERE;
    }
    const base = await this.git.commitOf({ root, revision: `${kept}^` });
    const onDisk = await this.snapshotOf(place);
    if (base === null || onDisk === null) {
      return FAILED;
    }
    const merge = await this.git.mergeTrees({
      root,
      base,
      ours: onDisk,
      theirs: kept,
    });
    if (merge.kind === "failed") {
      return FAILED;
    }
    if (merge.kind === "merged") {
      return (await this.written(place, { from: onDisk, to: merge.tree }))
        ? NOTHING_THERE
        : FAILED;
    }
    if (!overwrites) {
      return (await this.holdsNothingNew(place, onDisk)) ? "left" : FAILED;
    }
    const { paths } = merge;
    const conflict = await this.setAside(place, { onDisk, kept, paths });
    const tree = await this.git.takePaths({
      root,
      tree: merge.tree,
      from: kept,
      paths,
    });
    return conflict !== null &&
      tree !== null &&
      (await this.written(place, { from: onDisk, to: tree }))
      ? { kind: "put-back", conflict }
      : FAILED;
  }

  private async written(
    { root, ref }: UncommittedPlace,
    { from, to }: { from: string; to: string },
  ): Promise<boolean> {
    return (
      (await this.git.writeTree({ root, from, to })) &&
      this.git.deleteRefs({ root, prefix: ref })
    );
  }

  private async holdsNothingNew(
    { root, head }: UncommittedPlace,
    onDisk: string,
  ): Promise<boolean> {
    const changes = await this.git.changesBetween({
      root,
      from: head,
      to: onDisk,
    });
    return changes?.every(({ change }) => change === "deleted") === true;
  }

  private async setAside(
    { root, taskId }: UncommittedPlace,
    { onDisk, kept, paths }: { onDisk: string; kept: string; paths: string[] },
  ): Promise<UncommittedConflict | null> {
    const replaced = await this.git.changesBetween({
      root,
      from: onDisk,
      to: kept,
    });
    const tree = await this.git.takePaths({
      root,
      tree: kept,
      from: onDisk,
      paths,
    });
    if (replaced === null || tree === null) {
      return null;
    }
    const both = new Set(paths);
    const files = replaced
      .map(({ path }) => path)
      .filter((path) => both.has(path));
    this.logger.warn(
      "uncommitted files put back replace another version of them",
      { taskId, files: files.length },
    );
    const commit = await this.git.commitTree({
      root,
      tree,
      parent: kept,
      message: "verdikt: the version the files put back replaced",
    });
    if (commit === null) {
      return null;
    }
    const ref = `${REPLACED_REFS}/${taskId}/${commit}`;
    return (await this.git.setRef({ root, ref, commit }))
      ? { paths: files, commit }
      : null;
  }

  private async inLine(
    { taskId, state }: TaskAndState,
    work: (place: UncommittedPlace | null) => Promise<UncommittedPutBack>,
  ): Promise<UncommittedPutBack> {
    const queued = await this.folderOf(taskId);
    if (queued === null) {
      return NOTHING_THERE;
    }
    return this.line.run(dirname(queued), async () => {
      const root = await this.folderOf(taskId);
      if (root === null || (await this.disk.presence(root)) === "missing") {
        return NOTHING_THERE;
      }
      try {
        const head = await this.git.head(root);
        if (head === null && (await this.git.findRepository(root)) === null) {
          return await work(null);
        }
        return head === null
          ? FAILED
          : await work({
              taskId,
              root,
              ref: `${ARCHIVED_REFS}/${taskId}`,
              head,
              state,
            });
      } catch (error) {
        this.logger.error(
          "the uncommitted files of a worktree could not be kept or put back",
          { taskId, err: error },
        );
        return FAILED;
      }
    });
  }

  private async folderOf(taskId: string): Promise<string | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.ownsFolder() === true ? worktree.path : null;
  }
}

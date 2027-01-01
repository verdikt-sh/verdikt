import { Inject, Injectable } from "@nestjs/common";
import {
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
import {
  type GitRemoval,
  type GitUncommitted,
  type GitWorktreeEntry,
  GitService,
} from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type FolderPresence,
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreeRemovalDomainService } from "@repo/core/modules/worktree/domain/services/worktree-removal/worktree-removal.domain-service";
import type { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type { NotRemovable } from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import { WorktreeHeadService } from "@repo/core/modules/worktree/services/worktree-head/worktree-head.service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

export interface RemoveWorktreeInput {
  taskId: string;
  repoRoot: string;
  discardUncommitted: boolean;
}

export type FailedTry = Pick<RemoveWorktreeInput, "taskId" | "repoRoot">;

export type RemovalStop =
  | "no-worktree"
  | NotRemovable
  | "locked-by-other"
  | "uncommitted"
  | "timed-out"
  | "git-missing"
  | "git-too-old"
  | "unknown";

export interface WorktreeRemoval {
  git: "unregistered" | "registered";
  disk: "gone" | "present" | "unknown";
  stopped: RemovalStop | null;
}

interface RemovalInLine extends RemoveWorktreeInput {
  path: string;
  worktree: WorktreeAggregate;
}

interface RemovalTarget extends RemovalInLine {
  real: string;
  entry: GitWorktreeEntry;
}

const NO_WORKTREE: WorktreeRemoval = {
  git: "unregistered",
  disk: "unknown",
  stopped: "no-worktree",
};

const STOPS_OF_GIT: Partial<Record<GitRemoval, RemovalStop>> = {
  dirty: "uncommitted",
  locked: "locked-by-other",
  "timed-out": "timed-out",
};

function diskOf(presence: FolderPresence): WorktreeRemoval["disk"] {
  return presence === "missing" ? "gone" : presence;
}

@Injectable()
export class WorktreeRemovalService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly git: GitService,
    private readonly guard: WorktreeRemovalDomainService,
    private readonly line: WorktreeLineService,
    private readonly heads: WorktreeHeadService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public remove(input: RemoveWorktreeInput): Promise<WorktreeRemoval> {
    return this.line.onRemoval(input.taskId, async (worktree) => {
      if (worktree === null) {
        return NO_WORKTREE;
      }
      const { path } = worktree;
      return this.removeInLine({ ...input, path, worktree }).catch(
        (error: unknown) => this.failed(path, error),
      );
    });
  }

  public async clearFailedTry(task: FailedTry): Promise<void> {
    try {
      const failed = await this.failedTryOf(task.taskId);
      if (failed !== null) {
        await this.line.at(failed.path, () => this.clearInLine(task));
      }
    } catch (error) {
      this.notCleared(error);
    }
  }

  public async clearInLine({ taskId, repoRoot }: FailedTry): Promise<void> {
    try {
      const failed = await this.failedTryOf(taskId);
      if (failed === null) {
        return;
      }
      const { path } = failed;
      const real = await this.disk.realPath(path);
      const left = (await this.git.worktrees(repoRoot))?.some(
        (entry) =>
          (entry.path === path || entry.path === real) &&
          entry.locked === this.guard.lockReason(taskId),
      );
      if (left === true) {
        await this.removeInLine({
          taskId,
          repoRoot,
          path,
          worktree: failed,
          discardUncommitted: true,
        });
      }
    } catch (error) {
      this.notCleared(error);
    }
  }

  public async folderOf(taskId: string): Promise<FolderPresence> {
    const worktree = await this.worktrees.getById(taskId);
    if (worktree === null || !worktree.isReady()) {
      return "unknown";
    }
    return this.disk.presence(worktree.path);
  }

  public async uncommittedOf(taskId: string): Promise<GitUncommitted | null> {
    const worktree = await this.worktrees.getById(taskId);
    if (worktree === null || !worktree.ownsFolder()) {
      return null;
    }
    try {
      return await this.git.uncommitted({ worktree: worktree.path });
    } catch (error) {
      this.logger.error("the uncommitted files could not be read", {
        err: error,
      });
      return { kind: "unreadable" };
    }
  }

  private async failedTryOf(taskId: string): Promise<WorktreeAggregate | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.kind !== "worktree" || worktree.isReady()
      ? null
      : worktree;
  }

  private notCleared(error: unknown): void {
    this.logger.warn("the folder of a failed worktree could not be removed", {
      err: error,
    });
  }

  private async removeInLine(input: RemovalInLine): Promise<WorktreeRemoval> {
    const { taskId, repoRoot, path } = input;
    const facts = await this.disk.removalFacts({ path, repoRoot });
    const { real } = facts;
    const refused = this.guard.assertRemovable(facts);
    if (refused !== null || real === null) {
      return this.stopped(path, refused ?? "outside-worktrees");
    }
    const entries = await this.git.worktrees(repoRoot);
    if (entries === null) {
      this.logger.warn("the worktrees of a repository could not be listed", {
        repoRoot,
      });
      return this.stopped(path, "unknown");
    }
    const entry =
      entries.find((found) => found.path === path || found.path === real) ??
      null;
    if (entry === null) {
      return {
        git: "unregistered",
        disk: diskOf(await this.disk.presence(path)),
        stopped: null,
      };
    }
    if (entry.main) {
      return this.stopped(path, "repo-root");
    }
    if (
      entry.locked !== null &&
      entry.locked !== this.guard.lockReason(taskId)
    ) {
      return this.stopped(path, "locked-by-other");
    }
    return this.removeEntry({ ...input, real, entry });
  }

  private async removeEntry(target: RemovalTarget): Promise<WorktreeRemoval> {
    const { taskId, repoRoot, path, worktree, real, entry } = target;
    const at = { root: repoRoot, path: real };
    if (!(await this.heads.held({ taskId, repoRoot, entry }))) {
      return this.stopped(path, "unknown");
    }
    await this.heads.remember(worktree, entry);
    if (entry.locked !== null && !(await this.git.unlockWorktree(at))) {
      return this.stopped(path, "unknown");
    }
    let removal: GitRemoval = "failed";
    let gone = false;
    try {
      removal = await this.git.removeWorktree({
        ...at,
        force: target.discardUncommitted,
      });
      const after = await this.git.worktrees(repoRoot);
      gone =
        after !== null && !after.some((found) => found.path === entry.path);
    } finally {
      if (!gone) {
        await this.git.lockWorktree({
          ...at,
          reason: this.guard.lockReason(taskId),
        });
      }
    }
    return {
      git: gone ? "unregistered" : "registered",
      disk: diskOf(await this.disk.presence(path)),
      stopped: gone ? null : (STOPS_OF_GIT[removal] ?? "unknown"),
    };
  }

  private async stopped(
    path: string,
    stop: RemovalStop,
  ): Promise<WorktreeRemoval> {
    return {
      git: "registered",
      disk: diskOf(await this.disk.presence(path)),
      stopped: stop,
    };
  }

  private failed(path: string, error: unknown): Promise<WorktreeRemoval> {
    if (error instanceof GitMissingException) {
      return this.stopped(path, "git-missing");
    }
    if (error instanceof GitTooOldException) {
      return this.stopped(path, "git-too-old");
    }
    this.logger.error("a worktree could not be removed", { err: error });
    return this.stopped(path, "unknown");
  }
}

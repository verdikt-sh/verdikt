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
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

const ARCHIVED_REFS = "refs/verdikt/archived";

const CONFLICTED_REFS = "refs/verdikt/conflicted";

interface UncommittedPlace {
  taskId: string;
  root: string;
  ref: string;
  head: string;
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
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public keep(taskId: string): Promise<boolean> {
    return this.inLine(taskId, async (place) => {
      if (!(await this.applied(place))) {
        return false;
      }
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
      if (changes === null) {
        return false;
      }
      return changes.length === 0 || this.git.setRef({ root, ref, commit });
    });
  }

  public putBack(taskId: string): Promise<boolean> {
    return this.inLine(taskId, (place) => this.applied(place));
  }

  private snapshotOf({ root, head }: UncommittedPlace): Promise<string | null> {
    return this.git.snapshot({
      root,
      parent: head,
      message: "verdikt: uncommitted files of an archived task",
      whole: { ignored: [] },
      fromIndex: true,
    });
  }

  private async applied(place: UncommittedPlace): Promise<boolean> {
    const { root, ref } = place;
    const kept = await this.git.commitOf({ root, revision: ref });
    if (kept === null) {
      return true;
    }
    const base = await this.git.commitOf({ root, revision: `${kept}^` });
    const onDisk = await this.snapshotOf(place);
    if (base === null || onDisk === null) {
      return false;
    }
    const merge = await this.git.mergeTrees({
      root,
      base,
      ours: onDisk,
      theirs: kept,
    });
    return (
      merge.kind !== "failed" &&
      (merge.kind === "merged" || (await this.keptAside(place, kept))) &&
      (await this.git.writeTree({ root, from: onDisk, to: merge.tree })) &&
      this.git.deleteRefs({ root, prefix: ref })
    );
  }

  private async keptAside(
    { root, taskId }: UncommittedPlace,
    commit: string,
  ): Promise<boolean> {
    const ref = `${CONFLICTED_REFS}/${taskId}/${commit}`;
    this.logger.warn(
      "uncommitted files put back conflict with the worktree, their commit is kept",
      { taskId, ref },
    );
    return this.git.setRef({ root, ref, commit });
  }

  private async inLine(
    taskId: string,
    work: (place: UncommittedPlace) => Promise<boolean>,
  ): Promise<boolean> {
    const queued = await this.folderOf(taskId);
    if (queued === null) {
      return true;
    }
    return this.line.run(dirname(queued), async () => {
      const root = await this.folderOf(taskId);
      if (root === null || (await this.disk.presence(root)) === "missing") {
        return true;
      }
      try {
        const head = await this.git.head(root);
        return (
          head !== null &&
          (await work({
            taskId,
            root,
            ref: `${ARCHIVED_REFS}/${taskId}`,
            head,
          }))
        );
      } catch (error) {
        this.logger.error(
          "the uncommitted files of a worktree could not be kept or put back",
          { taskId, err: error },
        );
        return false;
      }
    });
  }

  private async folderOf(taskId: string): Promise<string | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.ownsFolder() === true ? worktree.path : null;
  }
}

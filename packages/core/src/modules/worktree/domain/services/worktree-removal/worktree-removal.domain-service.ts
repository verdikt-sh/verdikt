import { dirname } from "node:path";

import { Injectable } from "@nestjs/common";
import type {
  NotRemovable,
  RemovalFacts,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";

const LOCK_PREFIX = "verdikt:";
const DETACHED_REFS = "refs/verdikt/detached";

@Injectable()
export class WorktreeRemovalDomainService {
  public lockReason(taskId: string): string {
    return `${LOCK_PREFIX}${taskId}`;
  }

  public detachedRef(taskId: string, commit: string): string {
    return `${DETACHED_REFS}/${taskId}/${commit}`;
  }

  public assertRemovable({
    real,
    worktreesFolder,
    repoRoot,
    folder,
    sameDevice,
  }: RemovalFacts): NotRemovable | null {
    if (
      real === null ||
      worktreesFolder === null ||
      dirname(dirname(real)) !== worktreesFolder
    ) {
      return "outside-worktrees";
    }
    if (
      repoRoot === null ||
      repoRoot === real ||
      repoRoot.startsWith(`${real}/`)
    ) {
      return "repo-root";
    }
    if (sameDevice !== true) {
      return "other-device";
    }
    return folder === true ? null : "not-a-folder";
  }
}

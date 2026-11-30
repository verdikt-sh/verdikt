import { Injectable } from "@nestjs/common";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const ADDED_FILES = "repo";

@Injectable()
export class LockedCopiesFilesService {
  public constructor(private readonly worktrees: WorktreeService) {}

  public copyOf(path: string): string {
    return this.lockedCopyOf(path) ?? `${ADDED_FILES}/${path}`;
  }

  public lockedCopyOf(path: string): string | null {
    return this.worktrees.taskFolderFileOf(path)?.name ?? null;
  }

  public taskFolderOf(paths: readonly string[]): string | null {
    for (const path of paths) {
      const file = this.worktrees.taskFolderFileOf(path);
      if (file !== null) {
        return file.slug;
      }
    }
    return null;
  }
}

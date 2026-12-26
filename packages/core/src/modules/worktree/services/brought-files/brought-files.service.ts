import { Inject, Injectable } from "@nestjs/common";
import {
  type BroughtFile,
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";

@Injectable()
export class BroughtFilesService {
  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
  ) {}

  public async bringToTask(
    taskId: string,
    files: readonly BroughtFile[],
  ): Promise<void> {
    const worktree = await this.worktrees.getById(taskId);
    if (worktree?.isReady() !== true || !worktree.ownsFolder()) {
      return;
    }
    await this.bringInto(worktree.path, files);
  }

  public async bringInto(
    worktree: string,
    files: readonly BroughtFile[],
  ): Promise<void> {
    for (const file of files) {
      if (!(await this.holds(worktree, file))) {
        await this.disk.bringFile({ worktree, ...file });
      }
    }
  }

  private async holds(
    worktree: string,
    { path, content }: BroughtFile,
  ): Promise<boolean> {
    const expected = new TextEncoder().encode(content);
    const there = await this.disk.readFile({
      worktree,
      path,
      maxBytes: expected.length + 1,
      sniffBytes: 0,
    });
    return (
      there !== null && Buffer.compare(there.bytes, Buffer.from(expected)) === 0
    );
  }
}

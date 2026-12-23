import { rm, rmdir } from "node:fs/promises";

import type {
  LaneFolderInput,
  LaneFolderRemoval,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";

const LANE_FOLDERS = new LaneFolderDomainService();

export class LaneFoldersClient {
  public constructor(
    private readonly realOf: (path: string) => Promise<string | null>,
  ) {}

  public async remove({
    taskWorktree,
    path,
  }: LaneFolderInput): Promise<LaneFolderRemoval> {
    const [realPath, realLanesFolder] = await Promise.all([
      this.realOf(path),
      this.realOf(LANE_FOLDERS.lanesFolderOf(taskWorktree)),
    ]);
    if (!LANE_FOLDERS.mayRemove({ path, realPath, realLanesFolder })) {
      return "refused";
    }
    try {
      await rm(path, { recursive: true, force: true });
      return "removed";
    } catch {
      return "failed";
    }
  }

  public async removeIfEmpty(path: string): Promise<boolean> {
    try {
      await rmdir(path);
      return true;
    } catch {
      return false;
    }
  }
}

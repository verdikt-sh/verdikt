import { Injectable } from "@nestjs/common";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class UnattendedArchiveService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly scripts: ScriptService,
  ) {}

  public async needsNobody(taskId: string): Promise<boolean> {
    const worktree =
      (await this.worktrees.forTasks([taskId])).get(taskId) ?? null;
    if (worktree === null || worktree.status === "failed") {
      return true;
    }
    if (worktree.status !== "ready") {
      return false;
    }
    if (!(await this.tearsDownUnasked(taskId))) {
      return false;
    }
    const uncommitted = await this.worktrees.uncommittedOf(taskId);
    return uncommitted === null || uncommitted.kind === "listed";
  }

  private async tearsDownUnasked(taskId: string): Promise<boolean> {
    try {
      return await this.scripts.runsUnasked({ taskId, script: "teardown" });
    } catch (error) {
      if (error instanceof RepoGoneException) {
        return false;
      }
      throw error;
    }
  }
}

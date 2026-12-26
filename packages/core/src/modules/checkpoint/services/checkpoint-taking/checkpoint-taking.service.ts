import { Injectable } from "@nestjs/common";
import { CheckpointRefDomainService } from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import {
  type GitCheckpoint,
  GitService,
} from "@repo/core/modules/git/git.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface CodeWorkspace {
  root: string;
  taskFolder: string | null;
}

export interface CheckpointRequest {
  ref: string;
  name: string;
}

export interface LeavingRequest {
  taskId: string;
  left: string | null;
}

@Injectable()
export class CheckpointTakingService {
  public constructor(
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly refs: CheckpointRefDomainService,
  ) {}

  public async workspaceOf(taskId: string): Promise<CodeWorkspace | null> {
    if (!(await this.worktrees.ownsFolder(taskId))) {
      return null;
    }
    const place = await this.worktrees.placeOf(taskId);
    return place === null
      ? null
      : {
          root: place.path,
          taskFolder: await this.worktrees.taskFolderOf(taskId),
        };
  }

  public async take(
    workspace: CodeWorkspace,
    { ref, name }: CheckpointRequest,
  ): Promise<GitCheckpoint | null> {
    const taken = await this.made(workspace, name);
    return taken !== null &&
      (await this.git.setRef({
        root: workspace.root,
        ref,
        commit: taken.commit,
      }))
      ? taken
      : null;
  }

  public now(workspace: CodeWorkspace): Promise<GitCheckpoint | null> {
    return this.made(workspace, "the worktree is read");
  }

  public async leave(
    workspace: CodeWorkspace,
    { taskId, left }: LeavingRequest,
  ): Promise<GitCheckpoint | null> {
    const { root } = workspace;
    const taken = await this.made(workspace, `${left ?? "the task"} is left`);
    if (taken === null) {
      return null;
    }
    const { commit } = taken;
    if (left === null) {
      return (await this.setAside(root, { taskId, commit })) ? taken : null;
    }
    const ref = this.refs.last({ taskId, runKey: left });
    const [former = null] = (
      await this.git.refsUnder({ root, prefix: ref })
    ).flatMap((one) => (one.ref === ref ? [one.commit] : []));
    const isKept =
      former === null ||
      (await this.isSame(root, { former, commit })) ||
      (await this.setAside(root, { taskId, commit: former }));
    return isKept && (await this.git.setRef({ root, ref, commit }))
      ? taken
      : null;
  }

  private async isSame(
    root: string,
    { former, commit }: { former: string; commit: string },
  ): Promise<boolean> {
    const parentOf = (one: string, nth: number): Promise<string | null> =>
      this.git.commitOf({ root, revision: `${one}^${String(nth)}` });
    const [from, to, staged, stagedNow, changes] = await Promise.all([
      parentOf(former, 1),
      parentOf(commit, 1),
      parentOf(former, 2),
      parentOf(commit, 2),
      this.git.changesBetween({ root, from: former, to: commit }),
    ]);
    if (from === null || from !== to || changes?.length !== 0) {
      return false;
    }
    const between = { from: staged ?? from, to: stagedNow ?? from };
    const inIndex = await this.git.changesBetween({ root, ...between });
    return inIndex?.length === 0;
  }

  private setAside(
    root: string,
    { taskId, commit }: { taskId: string; commit: string },
  ): Promise<boolean> {
    const ref = this.refs.replaced(taskId, commit);
    return this.git.setRef({ root, ref, commit });
  }

  private made(
    { root, taskFolder }: CodeWorkspace,
    name: string,
  ): Promise<GitCheckpoint | null> {
    return this.git.checkpoint({
      root,
      message: `Verdikt checkpoint: ${name}`,
      folders: taskFolder === null ? [] : [taskFolder],
    });
  }
}

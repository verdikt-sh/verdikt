import { Injectable } from "@nestjs/common";
import type {
  MissingBranchState,
  MissingWorktreeResponseDto,
} from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.response.dto";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import {
  type WorktreeBranch,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

const REMOTE_PREFIX = "origin/";

const PLACE_STATES: Readonly<
  Record<NonNullable<WorktreeBranch["place"]>, MissingBranchState>
> = {
  local: "kept",
  remote: "kept",
  ambiguous: "kept",
};

function stateOf(place: WorktreeBranch["place"]): MissingBranchState {
  return place === null ? "gone" : PLACE_STATES[place];
}

function shownBase(base: string): string {
  return base.startsWith(REMOTE_PREFIX)
    ? base.slice(REMOTE_PREFIX.length)
    : base;
}

@Injectable()
export class WorktreePresenceService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly scripts: ScriptService,
  ) {}

  public async isMissing(taskId: string): Promise<boolean> {
    return (await this.worktrees.folderOf(taskId)) === "missing";
  }

  public async missing(taskId: string): Promise<MissingWorktreeResponseDto> {
    const [place, views] = await Promise.all([
      this.worktrees.placeOf(taskId),
      this.worktrees.forTasks([taskId]),
    ]);
    const path = place?.path ?? "";
    const name = views.get(taskId)?.branch ?? "";
    const repoId = place?.repoId ?? null;
    const repoRoot = repoId === null ? null : await this.repoRootOf(repoId);
    const branch =
      repoRoot === null
        ? null
        : await this.worktrees.branchOf({ taskId, repoRoot });
    return {
      kind: "missing",
      shown: path === "" ? "" : this.scripts.shown(path),
      branch:
        branch === null
          ? { name, state: "unknown", base: null }
          : {
              name: branch.name,
              state: stateOf(branch.place),
              base: shownBase(branch.base),
            },
    };
  }

  private async repoRootOf(repoId: string): Promise<string | null> {
    try {
      return (await this.repos.get(repoId)).root;
    } catch (error) {
      if (error instanceof RepoGoneException) {
        return null;
      }
      throw error;
    }
  }
}

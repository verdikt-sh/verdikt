import { Injectable } from "@nestjs/common";
import type { RunPlace } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import { RunBranchDomainService } from "@repo/core/modules/checkpoint/domain/services/run-branch/run-branch.domain-service";
import type { CodeWorkspace } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { RunBranchesService } from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const FALLBACK_BRANCH = "task";
const REF_FOLDER = /^refs\/(?:heads|remotes\/[^/]+)\//u;

@Injectable()
export class BranchChoiceService {
  public constructor(
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly names: RunBranchDomainService,
    private readonly branches: RunBranchesService,
  ) {}

  public async next(
    { root }: CodeWorkspace,
    { taskId, number }: { taskId: string; number: number },
  ): Promise<string> {
    const [current, view, taken, ofRuns] = await Promise.all([
      this.git.currentBranch(root),
      this.worktrees.forTasks([taskId]),
      this.git.branchRefs(root),
      this.branches.ofTasks([taskId]),
    ]);
    return this.names.next({
      branch: current ?? view.get(taskId)?.branch ?? FALLBACK_BRANCH,
      number,
      ofRuns: new Set(ofRuns.map(({ branch }) => branch)),
      taken: taken.map(({ ref }) => ref.replace(REF_FOLDER, "")),
    });
  }

  public async runIn(
    { root }: CodeWorkspace,
    { taskId, runs }: { taskId: string; runs: readonly string[] },
  ): Promise<string | null> {
    const [current, recorded] = await Promise.all([
      this.git.currentBranch(root),
      this.branches.ofTasks([taskId]),
    ]);
    const here = runs.findLast((runKey) =>
      recorded.some((one) => one.runKey === runKey && one.branch === current),
    );
    return here ?? runs.at(-1) ?? null;
  }

  public async ownBranch(
    { root }: CodeWorkspace,
    {
      checkpoint,
      taskId,
      runKey,
      runs,
    }: { checkpoint: string } & RunPlace & { runs: readonly string[] },
  ): Promise<{ name: string; created: boolean } | null> {
    const recorded = await this.branches.ofTasks([taskId]);
    const name = recorded.find((one) => one.runKey === runKey)?.branch ?? null;
    const later = new Set(runs.slice(runs.indexOf(runKey) + 1));
    if (
      name === null ||
      recorded.some((one) => one.branch === name && later.has(one.runKey))
    ) {
      return null;
    }
    const [tip, head, entries] = await Promise.all([
      this.git.commitOf({ root, revision: `refs/heads/${name}` }),
      this.git.commitOf({ root, revision: `${checkpoint}^1` }),
      this.git.worktrees(root),
    ]);
    const isElsewhere =
      entries?.some((entry) => entry.branch === name && entry.path !== root) ??
      true;
    return tip !== null && tip === head && !isElsewhere
      ? { name, created: false }
      : null;
  }
}

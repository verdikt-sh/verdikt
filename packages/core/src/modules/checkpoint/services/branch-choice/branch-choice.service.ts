import { Injectable } from "@nestjs/common";
import type { RunPlace } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import {
  RunBranchDomainService,
  type RunBranchKind,
} from "@repo/core/modules/checkpoint/domain/services/run-branch/run-branch.domain-service";
import type { CodeWorkspace } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { RunBranchesService } from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { playedRunIn } from "@repo/sdk/variant-path";

export interface ChosenBranch {
  name: string;
  created: boolean;
}

export interface ReturningRun extends RunPlace {
  kind: Exclude<RunBranchKind, "run">;
  number: number;
  checkpoint: string;
}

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

  public next(
    workspace: CodeWorkspace,
    { taskId, number }: { taskId: string; number: number },
  ): Promise<string> {
    return this.named(workspace, { taskId, number, kind: "run", own: null });
  }

  public async runIn(
    { root }: CodeWorkspace,
    { taskId, runs }: { taskId: string; runs: readonly string[] },
  ): Promise<string | null> {
    const [current, recorded] = await Promise.all([
      this.git.currentBranch(root),
      this.branches.ofTasks([taskId]),
    ]);
    const known = recorded.filter(({ runKey }) =>
      runs.includes(playedRunIn(runKey)?.key ?? runKey),
    );
    const here =
      known.findLast(({ branch }) => branch === current) ?? known.at(-1);
    return here?.runKey ?? runs.at(-1) ?? null;
  }

  public async returning(
    workspace: CodeWorkspace,
    { kind, number, checkpoint, taskId, runKey }: ReturningRun,
  ): Promise<ChosenBranch> {
    const { root } = workspace;
    const recorded = await this.branches.ofTasks([taskId]);
    const own = recorded.find((one) => one.runKey === runKey)?.branch ?? null;
    if (own !== null) {
      const [tip, head, current, entries] = await Promise.all([
        this.git.commitOf({ root, revision: `refs/heads/${own}` }),
        this.git.commitOf({ root, revision: `${checkpoint}^1` }),
        this.git.currentBranch(root),
        this.git.worktrees(root),
      ]);
      const isElsewhere =
        own !== current &&
        (entries?.some(({ branch }) => branch === own) ?? true);
      if (tip !== null && tip === head && !isElsewhere) {
        return { name: own, created: false };
      }
    }
    return {
      name: await this.named(workspace, { taskId, number, kind, own }),
      created: true,
    };
  }

  private async named(
    { root }: CodeWorkspace,
    {
      taskId,
      number,
      kind,
      own,
    }: {
      taskId: string;
      number: number;
      kind: RunBranchKind;
      own: string | null;
    },
  ): Promise<string> {
    const [current, view, taken, ofRuns] = await Promise.all([
      this.git.currentBranch(root),
      this.worktrees.forTasks([taskId]),
      this.git.branchRefs(root),
      this.branches.ofTasks([taskId]),
    ]);
    return this.names.next({
      kind,
      branch: own ?? current ?? view.get(taskId)?.branch ?? FALLBACK_BRANCH,
      number,
      ofRuns: new Set(ofRuns.map(({ branch }) => branch)),
      taken: taken.map(({ ref }) => ref.replace(REF_FOLDER, "")),
    });
  }
}

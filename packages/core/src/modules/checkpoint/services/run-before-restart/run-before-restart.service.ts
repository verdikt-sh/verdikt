import { Injectable } from "@nestjs/common";
import type { RunPlace } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import { CheckpointRefDomainService } from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import type { CodeWorkspace } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { RunBranchesService } from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { playedRunIn, playedRunKeyOf } from "@repo/sdk/variant-path";

export interface FormerRun extends RunPlace {
  former: string;
}

@Injectable()
export class RunBeforeRestartService {
  public constructor(
    private readonly git: GitService,
    private readonly refs: CheckpointRefDomainService,
    private readonly branches: RunBranchesService,
  ) {}

  public async nextOf(
    { root }: CodeWorkspace,
    { taskId, runKey }: RunPlace,
  ): Promise<{ former: string; number: number }> {
    const [listed, recorded] = await Promise.all([
      this.git.refsUnder({ root, prefix: this.refs.ofTask(taskId) }),
      this.branches.ofTasks([taskId]),
    ]);
    const known = [
      ...listed.map(({ ref }) => this.refs.placeOf(taskId, ref)?.runKey ?? ""),
      ...recorded.map((one) => one.runKey),
    ].flatMap((name) => {
      const played = playedRunIn(name);
      return played?.key === runKey ? [played.beforeRestart ?? 0] : [];
    });
    const number = Math.max(0, ...known) + 1;
    return {
      number,
      former: playedRunKeyOf({ key: runKey, beforeRestart: number }),
    };
  }

  public withFormer(
    runs: readonly string[],
    known: Iterable<string>,
  ): string[] {
    const played = [...new Set(known)]
      .map(playedRunIn)
      .filter((one) => one !== null);
    return runs.flatMap((runKey) => [
      ...played
        .flatMap(({ key, beforeRestart }) =>
          key === runKey && beforeRestart !== null ? [beforeRestart] : [],
        )
        .toSorted((one, other) => one - other)
        .map((beforeRestart) => playedRunKeyOf({ key: runKey, beforeRestart })),
      runKey,
    ]);
  }

  public async takesLast(
    { root }: CodeWorkspace,
    { taskId, runKey, former }: FormerRun,
  ): Promise<boolean> {
    const commit = await this.git.commitOf({
      root,
      revision: this.refs.last({ taskId, runKey }),
    });
    return (
      commit === null ||
      this.git.setRef({
        root,
        ref: this.refs.last({ taskId, runKey: former }),
        commit,
      })
    );
  }

  public async forget(
    { root }: CodeWorkspace,
    { taskId, former }: Omit<FormerRun, "runKey">,
  ): Promise<void> {
    const runKey = playedRunIn(former)?.key ?? former;
    await this.branches.givenBack({ taskId, runKey, former });
    const place = { taskId, runKey: former };
    const commit = await this.git.commitOf({
      root,
      revision: this.refs.last(place),
    });
    const isKept =
      commit === null ||
      (await this.git.setRef({
        root,
        ref: this.refs.replaced(taskId, commit),
        commit,
      }));
    if (isKept) {
      await this.git.deleteRefs({ root, prefix: this.refs.ofRun(place) });
    }
  }
}

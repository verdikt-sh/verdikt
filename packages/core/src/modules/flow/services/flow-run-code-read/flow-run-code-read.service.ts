import { Inject, Injectable } from "@nestjs/common";
import {
  CheckpointService,
  type CodeFile,
  type CodeFileInput,
  type RunCode,
  type RunCodeAt,
  type RunCodeCounts,
} from "@repo/core/modules/checkpoint/checkpoint.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  type ScriptDiff,
  TrustService,
} from "@repo/core/modules/trust/trust.service";
import { playedRunIn, playedRunKeyOf } from "@repo/sdk/variant-path";

export interface PlayedRunId {
  runId: string;
  beforeRestart: number | null;
}

export type OfRun<Read extends { runKey: string }> = Omit<Read, "runKey"> &
  PlayedRunId;

export interface RunCodeReadInput extends PlayedRunId {
  taskId: string;
  against: PlayedRunId | null;
}

export interface CodeFileDiff {
  kind: "lines" | Exclude<CodeFile["kind"], "text">;
  diff: ScriptDiff | null;
}

interface KeyedRuns {
  ids: ReadonlyMap<string, string>;
  keys: readonly string[];
}

@Injectable()
export class FlowRunCodeReadService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly checkpoints: CheckpointService,
    private readonly trust: TrustService,
  ) {}

  public async list(taskId: string): Promise<OfRun<RunCodeAt>[] | null> {
    const { ids, keys } = await this.keyed(taskId);
    const codes = await this.checkpoints.codesOf({ taskId, runs: keys });
    return codes === null ? null : this.named(codes, ids);
  }

  public async counts(taskId: string): Promise<OfRun<RunCodeCounts>[]> {
    const { ids, keys } = await this.keyed(taskId);
    return this.named(
      await this.checkpoints.countsOf({ taskId, runs: keys }),
      ids,
    );
  }

  public async read({
    taskId,
    against,
    ...run
  }: RunCodeReadInput): Promise<RunCode | null> {
    const { ids, keys } = await this.keyed(taskId);
    const keyOf = ({ runId, beforeRestart }: PlayedRunId): string | null => {
      const key = keys.find((one) => ids.get(one) === runId);
      return key === undefined ? null : playedRunKeyOf({ key, beforeRestart });
    };
    const runKey = keyOf(run);
    const other = against === null ? null : keyOf(against);
    if (runKey === null || (against !== null && other === null)) {
      return null;
    }
    return this.checkpoints.codeOf({
      taskId,
      runs: keys,
      runKey,
      against: other,
    });
  }

  public async fileDiff(input: CodeFileInput): Promise<CodeFileDiff | null> {
    const file = await this.checkpoints.fileOf(input);
    if (file === null) {
      return null;
    }
    return file.kind === "text"
      ? {
          kind: "lines",
          diff: this.trust.diffBetween(file.before, file.after),
        }
      : { kind: file.kind, diff: null };
  }

  private async keyed(taskId: string): Promise<KeyedRuns> {
    const runs = await this.runs.ofTasks([taskId]);
    const ids = new Map(
      runs.flatMap(({ id, key }) => (key === null ? [] : [[key, id] as const])),
    );
    return { ids, keys: [...ids.keys()] };
  }

  private named<Read extends { runKey: string }>(
    reads: readonly Read[],
    ids: ReadonlyMap<string, string>,
  ): OfRun<Read>[] {
    return reads.flatMap(({ runKey, ...read }) => {
      const { key, beforeRestart } = playedRunIn(runKey) ?? {
        key: runKey,
        beforeRestart: null,
      };
      const runId = ids.get(key);
      return runId === undefined ? [] : [{ ...read, runId, beforeRestart }];
    });
  }
}

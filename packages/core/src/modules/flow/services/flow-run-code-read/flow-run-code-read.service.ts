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

export type OfRun<Read extends { runKey: string }> = Omit<Read, "runKey"> & {
  runId: string;
};

export interface RunCodeReadInput {
  taskId: string;
  runId: string;
  against: string | null;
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
    runId,
    against,
  }: RunCodeReadInput): Promise<RunCode | null> {
    const { ids, keys } = await this.keyed(taskId);
    const keyOf = (id: string): string | null =>
      keys.find((key) => ids.get(key) === id) ?? null;
    const runKey = keyOf(runId);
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
      const runId = ids.get(runKey);
      return runId === undefined ? [] : [{ ...read, runId }];
    });
  }
}

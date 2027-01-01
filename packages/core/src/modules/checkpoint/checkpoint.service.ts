import { Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type {
  CheckpointsCarried,
  CodeSwitch,
  RunPlace,
  StepPlace,
  TakenCheckpoint,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import type {
  CodeFile,
  CodeFileInput,
  RunCode,
  RunCodeAt,
  RunCodeCounts,
  RunCodeInput,
  RunsOfTask,
} from "@repo/core/modules/checkpoint/domain/checkpoint/run-code.types";
import {
  CheckpointRefDomainService,
  type CodeKept,
  VERDIKT_REFS,
} from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import { CodeRefusalDomainService } from "@repo/core/modules/checkpoint/domain/services/code-refusal/code-refusal.domain-service";
import { BranchChoiceService } from "@repo/core/modules/checkpoint/services/branch-choice/branch-choice.service";
import {
  CheckpointTakingService,
  type CodeWorkspace,
} from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { CodeFileService } from "@repo/core/modules/checkpoint/services/code-file/code-file.service";
import {
  CodeMoveService,
  type SavedRuns,
} from "@repo/core/modules/checkpoint/services/code-move/code-move.service";
import { CodeSwitchJournalService } from "@repo/core/modules/checkpoint/services/code-switch-journal/code-switch-journal.service";
import { RunBranchesService } from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { RunCodeService } from "@repo/core/modules/checkpoint/services/run-code/run-code.service";
import {
  type RestartCodeInput,
  type RestartOutlook,
  type RestartOutlookInput,
  type ReturnOutlook,
  RunReturnService,
  type WorkOnInput,
} from "@repo/core/modules/checkpoint/services/run-return/run-return.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { playedRunIn } from "@repo/sdk/variant-path";

export type {
  CodeFile,
  CodeFileInput,
  CodeSwitch,
  RestartOutlook,
  ReturnOutlook,
  RunCode,
  RunCodeAt,
  RunCodeCounts,
  TakenCheckpoint,
};

export type KeptPlaces = ReadonlyMap<string, readonly string[]>;

export interface OutlookInput {
  taskId: string;
  number: number;
}

export interface CodeOutlook {
  current: string | null;
  branch: string;
  blocked: string | null;
}

export interface GoBackInput {
  taskId: string;
  runId: string;
  runKey: string;
  number: number;
  earlier: readonly string[];
  at: LeftPlace | null;
  carried: readonly string[];
}

export interface LeftPlace extends RunPlace {
  seq: number | null;
}

export interface StayInput {
  taskId: string;
  runKey: string;
  earlier: readonly string[];
}

@Injectable()
export class CheckpointService {
  private readonly logger: LoggerPort;
  private readonly queue = new KeyedQueue();
  private readonly taken = new Set<string>();

  public constructor(
    private readonly git: GitService,
    private readonly refs: CheckpointRefDomainService,
    private readonly refusals: CodeRefusalDomainService,
    private readonly taking: CheckpointTakingService,
    private readonly branches: RunBranchesService,
    private readonly choice: BranchChoiceService,
    private readonly journal: CodeSwitchJournalService,
    private readonly moves: CodeMoveService,
    private readonly returns: RunReturnService,
    private readonly codes: RunCodeService,
    private readonly files: CodeFileService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "checkpoint" });
  }

  public tellsSavedRunsWith(isSaved: SavedRuns): void {
    this.moves.tellsSavedRunsWith(isSaved);
  }

  public async takeBefore(step: StepPlace): Promise<void> {
    const ref = this.refs.before(step);
    if (this.taken.has(ref)) {
      return;
    }
    await this.queue
      .run(step.taskId, () => this.takenBefore(step, ref))
      .catch((error: unknown) => {
        this.logger.warn("the code before a step was not kept", {
          ...step,
          err: error,
        });
      });
  }

  public codesOf(input: RunsOfTask): Promise<RunCodeAt[] | null> {
    return this.codes.list(input);
  }

  public countsOf(input: RunsOfTask): Promise<RunCodeCounts[]> {
    return this.codes.counts(input);
  }

  public codeOf(input: RunCodeInput): Promise<RunCode | null> {
    return this.codes.read(input);
  }

  public fileOf(input: CodeFileInput): Promise<CodeFile | null> {
    return this.files.between(input);
  }

  public async ofRun(run: RunPlace): Promise<TakenCheckpoint[]> {
    const workspace = await this.taking.workspaceOf(run.taskId);
    if (workspace === null) {
      return [];
    }
    const listed = await this.git.refsUnder({
      root: workspace.root,
      prefix: this.refs.ofRun(run),
    });
    return listed
      .map(({ ref, commit, at }) => ({
        seq: this.refs.seqOf(run, ref),
        commit,
        at,
      }))
      .toSorted(
        (one, other) => (one.seq ?? Infinity) - (other.seq ?? Infinity),
      );
  }

  public async outlook({
    taskId,
    number,
  }: OutlookInput): Promise<CodeOutlook | null> {
    const workspace = await this.taking.workspaceOf(taskId);
    if (workspace === null) {
      return null;
    }
    const { root } = workspace;
    const [current, branch, operation] = await Promise.all([
      this.git.currentBranch(root),
      this.choice.next(workspace, { taskId, number }),
      this.git.operationIn(root),
    ]);
    return {
      current,
      branch,
      blocked: operation === null ? null : this.refusals.ofOperation(operation),
    };
  }

  public async runThere({ taskId, runs }: RunsOfTask): Promise<string | null> {
    const workspace = await this.taking.workspaceOf(taskId);
    return workspace === null
      ? null
      : this.choice.runIn(workspace, { taskId, runs });
  }

  public goBack(input: GoBackInput): Promise<string | null> {
    const { taskId, runId, runKey, number, at, carried, earlier } = input;
    return this.queue.run(taskId, async () => {
      const workspace = await this.taking.workspaceOf(taskId);
      if (workspace === null) {
        return null;
      }
      const branch = await this.moves.moved(workspace, {
        taskId,
        runId,
        restart: null,
        back: null,
        left: await this.choice.runIn(workspace, { taskId, runs: earlier }),
        from: this.refAt(at),
        carried,
        branchFor: async () => ({
          name: await this.choice.next(workspace, { taskId, number }),
          created: true,
        }),
      });
      await this.branches.record({ taskId, runKey, branch });
      return branch;
    });
  }

  public workOutlook(input: RunPlace): Promise<ReturnOutlook | null> {
    return this.inWorkspace(input.taskId, (workspace) =>
      this.returns.workOutlook(workspace, input),
    );
  }

  public workOn(input: WorkOnInput): Promise<string | null> {
    return this.queue.run(input.taskId, () =>
      this.inWorkspace(input.taskId, (workspace) =>
        this.returns.workOn(workspace, input),
      ),
    );
  }

  public restartOutlook(
    input: RestartOutlookInput,
  ): Promise<RestartOutlook | null> {
    return this.inWorkspace(input.taskId, (workspace) =>
      this.returns.restartOutlook(workspace, input),
    );
  }

  public restart(input: RestartCodeInput): Promise<string | null> {
    return this.queue.run(input.taskId, () =>
      this.inWorkspace(input.taskId, (workspace) =>
        this.returns.restart(workspace, input),
      ),
    );
  }

  public async staysOn({ taskId, runKey, earlier }: StayInput): Promise<void> {
    await this.queue
      .run(taskId, async () => {
        const workspace = await this.taking.workspaceOf(taskId);
        const left =
          workspace === null
            ? null
            : await this.choice.runIn(workspace, { taskId, runs: earlier });
        if (workspace === null || left === null) {
          return;
        }
        const taken = await this.taking.leave(workspace, { taskId, left });
        const branch = taken?.branch ?? null;
        if (branch !== null) {
          await this.branches.record({ taskId, runKey, branch });
        }
      })
      .catch((error: unknown) => {
        this.logger.warn("the code of a run left was not kept", {
          taskId,
          err: error,
        });
      });
  }

  public carry({ taskId, from, to, seqs }: CheckpointsCarried): Promise<void> {
    return this.queue.run(taskId, async () => {
      const workspace = await this.taking.workspaceOf(taskId);
      if (workspace === null) {
        return;
      }
      const { root } = workspace;
      const prefix = this.refs.ofRun({ taskId, runKey: to });
      await this.git.deleteRefs({ root, prefix });
      for (const ref of this.taken) {
        if (ref.startsWith(prefix)) {
          this.taken.delete(ref);
        }
      }
      for (const seq of seqs) {
        const commit = await this.git.commitOf({
          root,
          revision: this.refs.before({ taskId, runKey: from, seq }),
        });
        if (commit !== null) {
          const ref = this.refs.before({ taskId, runKey: to, seq });
          await this.git.setRef({ root, ref, commit });
        }
      }
    });
  }

  public cutShort(): Promise<CodeSwitch[]> {
    return this.journal.underWay();
  }

  public settle(taskId: string): Promise<void> {
    return this.queue.run(taskId, async () => {
      const workspace = await this.taking.workspaceOf(taskId);
      if (workspace !== null) {
        await this.moves.settled(workspace, taskId);
      }
    });
  }

  public undo(taskId: string): Promise<void> {
    return this.queue.run(taskId, async () => {
      const workspace = await this.taking.workspaceOf(taskId);
      if (workspace !== null) {
        await this.moves.undone(workspace, taskId);
      }
    });
  }

  public recover(taskId: string): Promise<void> {
    return this.queue.run(taskId, async () => {
      const workspace = await this.taking.workspaceOf(taskId);
      if (workspace !== null) {
        await this.moves.ended(workspace, { taskId, isTold: true });
      }
    });
  }

  public async wasPutBack(taskId: string): Promise<boolean> {
    return (await this.journal.of(taskId))?.state === "undone";
  }

  public async readPutBack(taskId: string): Promise<void> {
    if (await this.wasPutBack(taskId)) {
      await this.journal.forget(taskId);
    }
  }

  public drop(taskId: string): Promise<void> {
    return this.queue.run(taskId, async () => {
      const workspace = await this.taking.workspaceOf(taskId);
      if (workspace !== null) {
        const { root } = workspace;
        for (const prefix of this.refs.allOf(taskId)) {
          await this.git.deleteRefs({ root, prefix });
        }
      }
      await this.branches.forget(taskId);
      await this.journal.forget(taskId);
    });
  }

  public async keptIn(roots: readonly string[]): Promise<KeptPlaces> {
    const places = new Map<string, string[]>();
    for (const root of roots) {
      const keys = new Set(
        (await this.refsIn(root)).flatMap((ref) => {
          const kept = this.refs.keptBy(ref);
          return kept === null ? [] : [this.keyOf(kept)];
        }),
      );
      for (const key of keys) {
        places.set(key, [...(places.get(key) ?? []), root]);
      }
    }
    return places;
  }

  public removeKept(
    kept: CodeKept,
    { places, isFree }: { places: KeptPlaces; isFree: () => Promise<boolean> },
  ): Promise<boolean> {
    return this.queue.run(kept.taskId, async () => {
      const roots = places.get(this.keyOf(kept)) ?? [];
      const isHalfway =
        (await this.journal.of(kept.taskId))?.state === "under-way";
      return (
        roots.length > 0 &&
        !isHalfway &&
        (await isFree()) &&
        this.removeFrom(kept, roots)
      );
    });
  }

  private async removeFrom(
    kept: CodeKept,
    roots: readonly string[],
  ): Promise<boolean> {
    const prefixes = this.refs.keptOf(kept);
    for (const ref of this.taken) {
      if (prefixes.some((prefix) => ref.startsWith(prefix))) {
        this.taken.delete(ref);
      }
    }
    for (const root of roots) {
      for (const prefix of prefixes) {
        if (!(await this.git.deleteRefs({ root, prefix }))) {
          return false;
        }
      }
    }
    return true;
  }

  private keyOf({ taskId, kind }: CodeKept): string {
    return `${kind}/${taskId}`;
  }

  private async refsIn(root: string): Promise<string[]> {
    try {
      const refs = await this.git.refsUnder({ root, prefix: VERDIKT_REFS });
      return refs.map(({ ref }) => ref);
    } catch (error) {
      this.logger.warn("the code kept in a repository could not be listed", {
        err: error,
      });
      return [];
    }
  }

  private async inWorkspace<T>(
    taskId: string,
    work: (workspace: CodeWorkspace) => Promise<T>,
  ): Promise<T | null> {
    const workspace = await this.taking.workspaceOf(taskId);
    return workspace === null ? null : work(workspace);
  }

  private refAt(at: LeftPlace | null): string | null {
    if (at === null) {
      return null;
    }
    const { seq, ...run } = at;
    return seq === null
      ? this.refs.last(run)
      : this.refs.before({ ...run, seq });
  }

  private async takenBefore(step: StepPlace, ref: string): Promise<void> {
    const workspace = await this.taking.workspaceOf(step.taskId);
    if (this.taken.has(ref) || workspace === null) {
      return;
    }
    const { root } = workspace;
    if ((await this.git.commitOf({ root, revision: ref })) === null) {
      const taken = await this.taking.take(workspace, {
        ref,
        name: `before step ${String(step.seq)} of ${step.runKey}`,
      });
      if (taken === null) {
        throw new Error("git could not make the checkpoint");
      }
      if (taken.branch !== null && playedRunIn(step.runKey) !== null) {
        await this.branches.record({ ...step, branch: taken.branch });
      }
    }
    this.taken.add(ref);
  }
}

import { Injectable } from "@nestjs/common";
import { CodeStaysException } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.exceptions";
import type {
  RunPlace,
  StepPlace,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import { CheckpointRefDomainService } from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import { CodeRefusalDomainService } from "@repo/core/modules/checkpoint/domain/services/code-refusal/code-refusal.domain-service";
import {
  BranchChoiceService,
  type ChosenBranch,
} from "@repo/core/modules/checkpoint/services/branch-choice/branch-choice.service";
import type { CodeWorkspace } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import {
  CodeMoveService,
  NOT_KEPT,
  NOT_MOVED,
} from "@repo/core/modules/checkpoint/services/code-move/code-move.service";
import { RunBeforeRestartService } from "@repo/core/modules/checkpoint/services/run-before-restart/run-before-restart.service";
import {
  type RunBranch,
  RunBranchesService,
} from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { GitService } from "@repo/core/modules/git/git.service";

export interface WorkOnInput extends RunPlace {
  runs: readonly string[];
}

interface UnrecordedRun extends RunPlace {
  left: string | null;
  recorded: readonly RunBranch[];
}

export interface RestartOutlookInput extends WorkOnInput {
  at: Pick<StepPlace, "runKey" | "seq">;
}

export interface RestartCodeInput extends RestartOutlookInput {
  runId: string;
  playedAs: number;
}

export interface ReturnOutlook {
  branch: string;
  created: boolean;
  blocked: string | null;
}

export interface RestartOutlook extends ReturnOutlook {
  isThere: boolean;
}

@Injectable()
export class RunReturnService {
  public constructor(
    private readonly git: GitService,
    private readonly refs: CheckpointRefDomainService,
    private readonly refusals: CodeRefusalDomainService,
    private readonly choice: BranchChoiceService,
    private readonly branches: RunBranchesService,
    private readonly former: RunBeforeRestartService,
    private readonly moves: CodeMoveService,
  ) {}

  public async workOutlook(
    workspace: CodeWorkspace,
    { taskId, runKey }: RunPlace,
  ): Promise<ReturnOutlook | null> {
    const from = this.refs.last({ taskId, runKey });
    const checkpoint = await this.commitAt(workspace, from);
    return checkpoint === null
      ? null
      : this.outlookOf(workspace, {
          chosen: this.choice.returning(workspace, {
            kind: "back",
            number: 1,
            checkpoint,
            taskId,
            runKey,
          }),
        });
  }

  public async restartOutlook(
    workspace: CodeWorkspace,
    { taskId, runKey, at, runs }: RestartOutlookInput,
  ): Promise<RestartOutlook | null> {
    const from = this.refs.before({ taskId, ...at });
    const checkpoint = await this.commitAt(workspace, from);
    if (checkpoint === null) {
      return null;
    }
    const [there, { number }] = await Promise.all([
      this.choice.runIn(workspace, { taskId, runs }),
      this.former.nextOf(workspace, { taskId, runKey }),
    ]);
    const outlook = await this.outlookOf(workspace, {
      chosen: this.choice.returning(workspace, {
        kind: "restart",
        number,
        checkpoint,
        taskId,
        runKey,
      }),
    });
    return { ...outlook, isThere: there === runKey };
  }

  public async workOn(
    workspace: CodeWorkspace,
    { taskId, runKey, runs }: WorkOnInput,
  ): Promise<string> {
    const [left, recorded] = await Promise.all([
      this.choice.runIn(workspace, { taskId, runs }),
      this.branches.ofTasks([taskId]),
    ]);
    const branch = await this.moves.moved(workspace, {
      taskId,
      runId: null,
      restart: null,
      left,
      back: { runKey, former: null },
      from: this.refs.last({ taskId, runKey }),
      carried: [],
      branchFor: (checkpoint) =>
        this.choice.returning(workspace, {
          kind: "back",
          number: 1,
          checkpoint,
          taskId,
          runKey,
        }),
    });
    try {
      await this.branches.record({ taskId, runKey, branch });
      await this.moves.settled(workspace, taskId);
    } catch {
      await this.moves.undone(workspace, taskId);
      await this.recordedAsBefore({ taskId, runKey, left, recorded });
      throw new CodeStaysException(NOT_MOVED);
    }
    return branch;
  }

  public async restart(
    workspace: CodeWorkspace,
    { taskId, runId, runKey, at, playedAs, runs }: RestartCodeInput,
  ): Promise<string | null> {
    const from = this.refs.before({ taskId, ...at });
    if ((await this.commitAt(workspace, from)) === null) {
      return null;
    }
    await this.moves.nothingUnderWay(workspace, taskId);
    const [there, { former, number }] = await Promise.all([
      this.choice.runIn(workspace, { taskId, runs }),
      this.former.nextOf(workspace, { taskId, runKey }),
    ]);
    const isThere = there === runKey;
    const place = { taskId, runKey, former };
    try {
      if (!isThere && !(await this.former.takesLast(workspace, place))) {
        throw new CodeStaysException(NOT_KEPT);
      }
      const branch = await this.moves.moved(workspace, {
        taskId,
        runId,
        restart: { former, playedAs },
        left: isThere ? former : there,
        back: isThere ? null : { runKey, former },
        from,
        carried: [],
        branchFor: (checkpoint) =>
          this.choice.returning(workspace, {
            kind: "restart",
            number,
            checkpoint,
            taskId,
            runKey,
          }),
      });
      await this.branches.handsOver({ ...place, branch });
      return branch;
    } catch (error) {
      await this.moves.undone(workspace, taskId);
      await this.former.forget(workspace, place);
      throw error;
    }
  }

  private async recordedAsBefore({
    runKey,
    left,
    recorded,
  }: UnrecordedRun): Promise<void> {
    for (const one of [runKey, left]) {
      const before = recorded.find((run) => run.runKey === one);
      if (before !== undefined) {
        await this.branches.record(before);
      }
    }
  }

  private commitAt(
    { root }: CodeWorkspace,
    revision: string,
  ): Promise<string | null> {
    return this.git.commitOf({ root, revision });
  }

  private async outlookOf(
    { root }: CodeWorkspace,
    { chosen }: { chosen: Promise<ChosenBranch> },
  ): Promise<ReturnOutlook> {
    const [{ name, created }, operation] = await Promise.all([
      chosen,
      this.git.operationIn(root),
    ]);
    return {
      branch: name,
      created,
      blocked: operation === null ? null : this.refusals.ofOperation(operation),
    };
  }
}

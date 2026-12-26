import { Injectable } from "@nestjs/common";
import { CodeStaysException } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.exceptions";
import type {
  CodeSwitch,
  CodeSwitchWritten,
  RestartedRun,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import { CheckpointRefDomainService } from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import { CodeRefusalDomainService } from "@repo/core/modules/checkpoint/domain/services/code-refusal/code-refusal.domain-service";
import type { ChosenBranch } from "@repo/core/modules/checkpoint/services/branch-choice/branch-choice.service";
import {
  CheckpointTakingService,
  type CodeWorkspace,
} from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { CodeSwitchJournalService } from "@repo/core/modules/checkpoint/services/code-switch-journal/code-switch-journal.service";
import {
  CodeSwitchService,
  type SwitchBack,
} from "@repo/core/modules/checkpoint/services/code-switch/code-switch.service";
import { RunBeforeRestartService } from "@repo/core/modules/checkpoint/services/run-before-restart/run-before-restart.service";
import {
  type ReturningDocuments,
  SwitchTargetService,
} from "@repo/core/modules/checkpoint/services/switch-target/switch-target.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export interface SavedPlace {
  runId: string;
  seq: number | null;
}

export type SavedRuns = (place: SavedPlace) => Promise<boolean>;

export interface CodeMove {
  taskId: string;
  runId: string | null;
  restart: RestartedRun | null;
  left: string | null;
  back: ReturningDocuments | null;
  from: string | null;
  carried: readonly string[];
  branchFor: (checkpoint: string) => Promise<ChosenBranch>;
}

export const NOT_KEPT =
  "Git could not keep the files of this worktree, so nothing changed.";

const NOT_READ =
  "Git could not read the files Verdikt kept to start from, so nothing changed.";

const DISTURBED =
  "Files of this worktree changed while Verdikt was about to replace them, so nothing changed. Start again once nothing writes in it.";

export const NOT_MOVED =
  "Git could not change the files of this worktree. Verdikt put them all back: nothing started, and nothing was lost.";

const NOT_PUT_BACK =
  "Verdikt was stopped while it was changing the files of this worktree, and could not put them all back yet. Everything is kept: free some disk space or close what holds these files, then start again.";

@Injectable()
export class CodeMoveService {
  private readonly logger: LoggerPort;
  private isSaved: SavedRuns = () => Promise.resolve(false);

  public constructor(
    private readonly git: GitService,
    private readonly refs: CheckpointRefDomainService,
    private readonly refusals: CodeRefusalDomainService,
    private readonly taking: CheckpointTakingService,
    private readonly journal: CodeSwitchJournalService,
    private readonly targets: SwitchTargetService,
    private readonly switches: CodeSwitchService,
    private readonly former: RunBeforeRestartService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "checkpoint" });
  }

  public tellsSavedRunsWith(isSaved: SavedRuns): void {
    this.isSaved = isSaved;
  }

  public async moved(
    workspace: CodeWorkspace,
    move: CodeMove,
  ): Promise<string> {
    const { taskId } = move;
    await this.nothingUnderWay(workspace, taskId);
    const one = await this.prepared(workspace, move);
    const kept = await this.git.setRef({
      root: workspace.root,
      ref: this.refs.switchOf(taskId),
      commit: one.target,
    });
    if (!kept) {
      throw new CodeStaysException(NOT_KEPT);
    }
    if (await this.switches.isDisturbed(workspace, one)) {
      throw new CodeStaysException(DISTURBED);
    }
    const failure = await this.switches.made(workspace, one).then(
      (made) => (made ? null : new Error("git stopped a code switch")),
      (error: unknown) => error,
    );
    if (failure !== null) {
      this.logger.error("the code of a run could not be put in its worktree", {
        taskId,
        err: failure,
      });
      await this.undone(workspace, taskId);
      throw new CodeStaysException(NOT_MOVED);
    }
    return one.toBranch;
  }

  public async settled(
    workspace: CodeWorkspace,
    taskId: string,
  ): Promise<void> {
    const one = await this.underWay(taskId);
    if (one !== null) {
      await this.switches.settled(workspace, one);
    }
  }

  public undone(workspace: CodeWorkspace, taskId: string): Promise<void> {
    return this.ended(workspace, { taskId, isTold: false });
  }

  public async ended(
    workspace: CodeWorkspace,
    { taskId, isTold }: { taskId: string; isTold: boolean },
  ): Promise<void> {
    const one = await this.underWay(taskId);
    if (one === null) {
      return;
    }
    const { runId, restart } = one;
    const seq = restart?.playedAs ?? null;
    await (runId !== null && (await this.isSaved({ runId, seq }))
      ? this.switches.settled(workspace, one)
      : this.putBack(workspace, { one, isTold }));
  }

  public async nothingUnderWay(
    workspace: CodeWorkspace,
    taskId: string,
  ): Promise<void> {
    const isCutShort = (await this.underWay(taskId)) !== null;
    const operation = await this.git.operationIn(workspace.root);
    if (operation !== null && !(isCutShort && operation === "locked")) {
      throw new CodeStaysException(this.refusals.ofOperation(operation));
    }
    await this.ended(workspace, { taskId, isTold: false });
    if (
      operation === "locked" &&
      (await this.git.operationIn(workspace.root)) !== null
    ) {
      throw new CodeStaysException(this.refusals.ofOperation(operation));
    }
  }

  private async underWay(taskId: string): Promise<CodeSwitchWritten | null> {
    const one = await this.journal.of(taskId);
    return one?.state === "under-way" ? one : null;
  }

  private async prepared(
    workspace: CodeWorkspace,
    { taskId, runId, restart, left, back, from, carried, branchFor }: CodeMove,
  ): Promise<CodeSwitch> {
    const { root } = workspace;
    const start =
      from === null ? null : await this.git.commitOf({ root, revision: from });
    if (from !== null && start === null) {
      throw new CodeStaysException(NOT_READ);
    }
    const now = await this.taking.leave(workspace, { taskId, left });
    if (now === null) {
      throw new CodeStaysException(NOT_KEPT);
    }
    const checkpoint = start ?? now.commit;
    const target = await this.targets.made(workspace, {
      checkpoint,
      now: now.commit,
      left,
      back,
      carried,
    });
    if (target === null) {
      throw new CodeStaysException(NOT_KEPT);
    }
    const between = { root, from: now.commit, to: target };
    const obstacle = await this.git.obstacleBetween(between);
    if (obstacle !== null) {
      throw new CodeStaysException(this.refusals.ofObstacle(obstacle));
    }
    const { name, created } = await branchFor(checkpoint);
    return {
      taskId,
      runId,
      restart,
      state: "under-way",
      fromBranch: now.branch,
      toBranch: name,
      created,
      now: now.commit,
      target,
    };
  }

  private async putBack(
    workspace: CodeWorkspace,
    { one, isTold }: { one: CodeSwitchWritten; isTold: boolean },
  ): Promise<void> {
    const { taskId } = one;
    let back: SwitchBack;
    try {
      back = await this.switches.undone(workspace, one);
    } catch (error) {
      this.logger.error("a code switch cut short could not be undone", {
        taskId,
        err: error,
      });
      throw new CodeStaysException(NOT_PUT_BACK);
    }
    if (back === "undone" && one.restart !== null) {
      const { former } = one.restart;
      await this.former.forget(workspace, { taskId, former });
    }
    if (back === "undone" && isTold) {
      await this.journal.becomes(taskId, "undone");
    } else {
      await this.journal.forget(taskId);
    }
    await this.git.deleteRefs({
      root: workspace.root,
      prefix: this.refs.switchOf(taskId),
    });
  }
}

import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type {
  CodeSwitch,
  CodeSwitchWritten,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import { DocumentsSetAsideEvent } from "@repo/core/modules/checkpoint/domain/checkpoint/documents-set-aside.event";
import { CheckpointRefDomainService } from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import type { CodeWorkspace } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { CodeSwitchJournalService } from "@repo/core/modules/checkpoint/services/code-switch-journal/code-switch-journal.service";
import { SwitchTargetService } from "@repo/core/modules/checkpoint/services/switch-target/switch-target.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

interface SwitchSide {
  head: string;
  index: string;
}

export type SwitchBack = "undone" | "moved-on";

@Injectable()
export class CodeSwitchService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly refs: CheckpointRefDomainService,
    private readonly journal: CodeSwitchJournalService,
    private readonly targets: SwitchTargetService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "checkpoint" });
  }

  public async made(
    { root }: CodeWorkspace,
    one: CodeSwitch,
  ): Promise<boolean> {
    const to = await this.targetSide(root, one);
    const { taskId, toBranch, now, target } = one;
    await this.journal.write(one);
    const branched =
      !one.created ||
      (await this.git.createBranch({
        root,
        branch: toBranch,
        commit: to.head,
      }));
    if (!branched) {
      return false;
    }
    const written =
      (await this.git.writeTree({ root, from: now, to: target })) &&
      (await this.git.checkOut({
        root,
        branch: toBranch,
        commit: to.head,
        index: to.index,
      }));
    if (written) {
      await this.worktrees.leavesOn(taskId, {
        branch: toBranch,
        head: to.head,
      });
    }
    return written;
  }

  public async isDisturbed(
    { root }: CodeWorkspace,
    between: Pick<CodeSwitch, "now" | "target">,
  ): Promise<boolean> {
    const there = await this.thereOver(root, between);
    const since = { from: between.now, to: there };
    return (await this.changedPaths(root, since)).length > 0;
  }

  public async undone(
    { root }: CodeWorkspace,
    { since, ...one }: CodeSwitchWritten,
  ): Promise<SwitchBack> {
    const { taskId, fromBranch, toBranch, now, target } = one;
    const [from, to, head, branch] = await Promise.all([
      this.sideOf(root, now),
      this.targetSide(root, one),
      this.git.head(root),
      this.git.currentBranch(root),
    ]);
    const isOnTarget = branch === toBranch && head === to.head;
    const isOnStart = branch === fromBranch && head === from.head;
    if (!isOnTarget && !isOnStart) {
      this.logger.warn("the worktree moved on from a code switch cut short", {
        taskId,
        branch,
      });
      return "moved-on";
    }
    if (!(await this.git.clearLocks({ root, since }))) {
      throw new Error("a lock git holds stops the undo of a code switch");
    }
    await this.filesBack(root, { taskId, now, target });
    if (
      isOnTarget &&
      !(await this.git.checkOut({
        root,
        branch: fromBranch,
        commit: from.head,
        index: from.index,
      }))
    ) {
      throw new Error("git could not go back to the branch before the switch");
    }
    if (one.created) {
      await this.git.dropBranch({ root, branch: toBranch, commit: to.head });
    }
    await this.worktrees.leavesOn(taskId, {
      branch: fromBranch,
      head: from.head,
    });
    return "undone";
  }

  public async settled(
    workspace: CodeWorkspace,
    one: CodeSwitch,
  ): Promise<void> {
    const { taskId } = one;
    const moves = await this.targets.documentsMoved(workspace, one);
    if (moves.length > 0) {
      this.events.publish(new DocumentsSetAsideEvent({ taskId, moves }));
    }
    await this.journal.forget(taskId);
    await this.git.deleteRefs({
      root: workspace.root,
      prefix: this.refs.switchOf(taskId),
    });
  }

  private async filesBack(
    root: string,
    { taskId, now, target }: Pick<CodeSwitch, "taskId" | "now" | "target">,
  ): Promise<void> {
    const there = await this.thereOver(root, { now, target });
    const other = new Set(
      await this.changedPaths(root, { from: target, to: there }),
    );
    const own = (
      await this.changedPaths(root, { from: now, to: there })
    ).filter((path) => other.has(path));
    if (
      own.length > 0 &&
      !(await this.git.setRef({
        root,
        ref: this.refs.replaced(taskId, there),
        commit: there,
      }))
    ) {
      throw new Error("git could not keep the files a code switch left");
    }
    if (!(await this.git.writeTree({ root, from: there, to: now }))) {
      throw new Error("git could not put back the files of a code switch");
    }
  }

  private async thereOver(
    root: string,
    { now, target }: Pick<CodeSwitch, "now" | "target">,
  ): Promise<string> {
    const there = await this.git.snapshotPaths({
      root,
      base: now,
      paths: await this.changedPaths(root, { from: now, to: target }),
      message: "Verdikt checkpoint: the files a code switch touches",
    });
    if (there === null) {
      throw new Error("git could not read the files of a code switch");
    }
    return there;
  }

  private async changedPaths(
    root: string,
    between: { from: string; to: string },
  ): Promise<string[]> {
    const changes = await this.git.changesBetween({ root, ...between });
    if (changes === null) {
      throw new Error("git could not compare the files of a code switch");
    }
    return changes.map(({ path }) => path);
  }

  private targetSide(
    root: string,
    { target }: Pick<CodeSwitch, "target">,
  ): Promise<SwitchSide> {
    return this.sideOf(root, `${target}^`);
  }

  private async sideOf(root: string, commit: string): Promise<SwitchSide> {
    const [head, staged] = await Promise.all([
      this.git.commitOf({ root, revision: `${commit}^1` }),
      this.git.commitOf({ root, revision: `${commit}^2` }),
    ]);
    if (head === null) {
      throw new Error("git could not read the commit of a checkpoint");
    }
    return { head, index: staged ?? head };
  }
}

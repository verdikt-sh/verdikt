import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreeRemovalDomainService } from "@repo/core/modules/worktree/domain/services/worktree-removal/worktree-removal.domain-service";
import { WorktreeBranchChangedEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-branch-changed.event";
import type { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type { WorktreeHead } from "@repo/core/modules/worktree/domain/worktree/worktree.types";

interface HeldHead {
  taskId: string;
  repoRoot: string;
  entry: WorktreeHead;
}

interface HeadBack {
  worktree: WorktreeAggregate;
  repoRoot: string;
  entry: WorktreeHead;
}

@Injectable()
export class WorktreeHeadService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    private readonly git: GitService,
    private readonly removal: WorktreeRemovalDomainService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async held({ taskId, repoRoot, entry }: HeldHead): Promise<boolean> {
    const { branch, head } = entry;
    if (branch !== null) {
      return true;
    }
    const held =
      head !== null &&
      (await this.git.setRef({
        root: repoRoot,
        ref: this.removal.detachedRef(taskId, head),
        commit: head,
      }));
    if (!held) {
      this.logger.error("the commit of a detached worktree was not kept", {
        taskId,
        commit: head,
      });
    }
    return held;
  }

  public async remember(
    worktree: WorktreeAggregate,
    entry: WorktreeHead,
  ): Promise<void> {
    if (worktree.leavesOn(entry, this.clock.now())) {
      await this.worktrees.save(worktree);
    }
  }

  public async switched(taskId: string, entry: WorktreeHead): Promise<void> {
    const worktree = await this.worktrees.getById(taskId);
    if (worktree === null) {
      return;
    }
    await this.remember(worktree, entry);
    if (entry.branch !== null) {
      this.events.publish(new WorktreeBranchChangedEvent(taskId, entry.branch));
    }
  }

  public async back({ worktree, repoRoot, entry }: HeadBack): Promise<void> {
    const { taskId, detachedCommit } = worktree;
    if (detachedCommit === null) {
      return;
    }
    try {
      worktree.comesBack(this.clock.now());
      await this.worktrees.save(worktree);
      if (entry.branch !== null || entry.head !== detachedCommit) {
        return;
      }
      const prefix = this.removal.detachedRef(taskId, detachedCommit);
      if (!(await this.git.deleteRefs({ root: repoRoot, prefix }))) {
        this.logger.warn("the detached ref of a restored worktree stayed", {
          taskId,
        });
      }
    } catch (error) {
      this.logger.warn("the detached ref of a restored worktree stayed", {
        taskId,
        err: error,
      });
    }
  }
}

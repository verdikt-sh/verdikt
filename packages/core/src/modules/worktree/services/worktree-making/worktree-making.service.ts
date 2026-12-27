import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { CheckoutReadyEvent } from "@repo/core/modules/worktree/domain/worktree/checkout-ready.event";
import { WorktreeFailedEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-failed.event";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import type {
  WorktreeAggregate,
  WorktreeFailure,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import {
  type CheckoutTaskInput,
  type CreateWorktreeInput,
  WorktreeCreationService,
} from "@repo/core/modules/worktree/services/worktree-creation/worktree-creation.service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";
import { WorktreeRemovalService } from "@repo/core/modules/worktree/services/worktree-removal/worktree-removal.service";
import {
  BEING_MADE,
  CUT_BEFORE_MAKING,
  NEVER_STARTED,
  NOT_WRITTEN_DOWN,
  type WorktreeView,
  WorktreeViewService,
} from "@repo/core/modules/worktree/services/worktree-view/worktree-view.service";
import { WorktreeWaitService } from "@repo/core/modules/worktree/services/worktree-wait/worktree-wait.service";

export interface WorktreeRetryRead {
  repoId: string | null;
  written: { startRef: string | null; launchNote: string | null } | null;
  neverMade: boolean;
}

export type WorktreeRetryPlan =
  | { kind: "worktree"; input: CreateWorktreeInput }
  | { kind: "checkout"; input: CheckoutTaskInput };

@Injectable()
export class WorktreeMakingService {
  private readonly logger: LoggerPort;
  private readonly making = new Map<string, PromiseWithResolvers<void>>();
  private readonly unwritten = new Map<string, WorktreeView>();

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly line: WorktreeLineService,
    private readonly creation: WorktreeCreationService,
    private readonly removals: WorktreeRemovalService,
    private readonly views: WorktreeViewService,
    private readonly waits: WorktreeWaitService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async create(
    input: CreateWorktreeInput,
    keepTask: () => Promise<void>,
  ): Promise<WorktreeView> {
    this.begin(input.taskId);
    try {
      await keepTask();
    } catch (error) {
      this.end(input.taskId);
      throw error;
    }
    this.unwritten.delete(input.taskId);
    return this.made(input, { again: false });
  }

  public async retry(
    taskId: string,
    planOf: (read: WorktreeRetryRead) => Promise<WorktreeRetryPlan>,
  ): Promise<WorktreeView> {
    if (this.making.has(taskId)) {
      return BEING_MADE;
    }
    this.begin(taskId);
    let plan: WorktreeRetryPlan;
    try {
      const worktree = await this.worktrees.getById(taskId);
      if (worktree?.isReady() === true) {
        this.end(taskId);
        return this.views.viewOf(worktree);
      }
      plan = await planOf({
        repoId: worktree?.repoId ?? null,
        written: worktree,
        neverMade: worktree === null && !this.unwritten.has(taskId),
      });
      if (plan.kind === "checkout") {
        const view = await this.onCheckout(plan.input, () => Promise.resolve());
        this.end(taskId);
        return view;
      }
    } catch (error) {
      this.end(taskId);
      throw error;
    }
    this.unwritten.delete(taskId);
    return this.made(plan.input, { again: true });
  }

  public cutBeforeMaking(taskId: string): void {
    this.unwritten.set(taskId, CUT_BEFORE_MAKING);
  }

  public async whenMade(taskId: string, signal: AbortSignal): Promise<void> {
    const making = this.making.get(taskId);
    if (making === undefined || signal.aborted) {
      return;
    }
    const aborted = Promise.withResolvers<void>();
    const stop = (): void => {
      aborted.resolve();
    };
    signal.addEventListener("abort", stop, { once: true });
    await Promise.race([making.promise, aborted.promise]);
    signal.removeEventListener("abort", stop);
  }

  public async onCheckout(
    input: CheckoutTaskInput,
    keepTask: () => Promise<void>,
  ): Promise<WorktreeView> {
    const view = this.views.viewOf(await this.creation.onCheckout(input));
    await keepTask();
    this.events.publish(new CheckoutReadyEvent(input.taskId));
    this.waits.wake(input.taskId);
    return view;
  }

  public async failureOf(taskId: string): Promise<WorktreeFailure | null> {
    const view = this.writtenViewOf(
      taskId,
      (await this.worktrees.getById(taskId)) ?? undefined,
    );
    return view === null || this.making.has(taskId)
      ? null
      : this.views.failureIn(view);
  }

  public async forTasks(
    taskIds: readonly string[],
  ): Promise<Map<string, WorktreeView>> {
    const making = new Set(this.making.keys());
    const all = await this.worktrees.findAll();
    const byTask = new Map(all.map((worktree) => [worktree.taskId, worktree]));
    return new Map(
      taskIds.map((taskId): [string, WorktreeView] => {
        const view = this.writtenViewOf(taskId, byTask.get(taskId));
        return [
          taskId,
          making.has(taskId) && view?.status !== "ready"
            ? BEING_MADE
            : (view ?? NEVER_STARTED),
        ];
      }),
    );
  }

  private begin(taskId: string): void {
    this.making.set(taskId, Promise.withResolvers<void>());
  }

  private end(taskId: string): void {
    this.making.get(taskId)?.resolve();
    this.making.delete(taskId);
    this.waits.wake(taskId);
  }

  private async made(
    input: CreateWorktreeInput,
    { again }: { again: boolean },
  ): Promise<WorktreeView> {
    const folder = join(this.disk.worktreesFolder(), input.repoName);
    await this.refreshed(input);
    return this.line
      .run(folder, async () => {
        if (again) {
          await this.removals.clearFailedTry(input);
        }
        return this.creation.build(input, folder);
      })
      .then((worktree) => this.views.viewOf(worktree))
      .catch((error: unknown) => {
        this.logger.error("a worktree could not be written down", {
          err: error,
        });
        this.unwritten.set(input.taskId, NOT_WRITTEN_DOWN);
        return NOT_WRITTEN_DOWN;
      })
      .then((view) => {
        this.end(input.taskId);
        this.published(input, view);
        return view;
      });
  }

  private async refreshed({ refresh }: CreateWorktreeInput): Promise<void> {
    try {
      await refresh?.();
    } catch (error) {
      this.logger.warn("what a worktree starts from could not be refreshed", {
        err: error,
      });
    }
  }

  private published(input: CreateWorktreeInput, view: WorktreeView): void {
    if (view.status === "ready" && view.path !== null) {
      this.events.publish(
        new WorktreeReadyEvent(input.taskId, input.repoRoot, view.path),
      );
      return;
    }
    const failure = this.views.failureIn(view);
    if (failure !== null) {
      this.events.publish(new WorktreeFailedEvent(input.taskId, failure));
    }
  }

  private writtenViewOf(
    taskId: string,
    worktree: WorktreeAggregate | undefined,
  ): WorktreeView | null {
    const unwritten = this.unwritten.get(taskId);
    if (unwritten !== undefined) {
      return unwritten;
    }
    return worktree === undefined ? null : this.views.viewOf(worktree);
  }
}

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { RestoredTaskResponseDto } from "@repo/core/modules/archive/commands/restore-task/restore-task.response.dto";
import {
  RESTORE_RUN_REPOSITORY,
  type RestoreRunRepositoryPort,
} from "@repo/core/modules/archive/database/restore-run/restore-run.repository.port";
import { RestoreRunAggregate } from "@repo/core/modules/archive/domain/restore-run/restore-run.aggregate";
import type { RestoreRunSnapshotResponseDto } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.response.dto";
import { ArchiveRunService } from "@repo/core/modules/archive/services/archive-run/archive-run.service";
import {
  type RecreateBranch,
  type RestoreOutcome,
  RestoreRunService,
} from "@repo/core/modules/archive/services/restore-run/restore-run.service";
import {
  type WatchRestoreInput,
  type WatchRestoreOptions,
  RestoreWatchService,
} from "@repo/core/modules/archive/services/restore-run/restore-watch.service";
import { WorktreePresenceService } from "@repo/core/modules/archive/services/worktree-presence/worktree-presence.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";

export interface StartWorktreeInput {
  taskId: string;
  branch: RecreateBranch;
}

@Injectable()
export class RestoreService {
  private readonly outcomes = new Map<string, Promise<RestoreOutcome>>();
  private loaded = false;

  public constructor(
    @Inject(RESTORE_RUN_REPOSITORY)
    private readonly runs: RestoreRunRepositoryPort,
    private readonly runner: RestoreRunService,
    private readonly stream: RestoreWatchService,
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
    private readonly presence: WorktreePresenceService,
    private readonly archiveRuns: ArchiveRunService,
    private readonly clock: ClockService,
  ) {}

  public async start(
    taskId: string,
    after: Promise<unknown> | null,
  ): Promise<RestoredTaskResponseDto> {
    const known = await this.known(taskId);
    if (known?.isLive() === true) {
      return {
        task: await this.tasks.restore(taskId),
        sessionId: known.sessionId,
      };
    }
    const release = this.runner.reserve(taskId);
    try {
      return await this.startTask({ taskId, known, after });
    } finally {
      release();
    }
  }

  public async startWorktree({
    taskId,
    branch,
  }: StartWorktreeInput): Promise<RestoredTaskResponseDto> {
    const known = await this.known(taskId);
    if (known?.isLive() === true) {
      return {
        task: await this.tasks.restore(taskId),
        sessionId: known.sessionId,
      };
    }
    const release = this.runner.reserve(taskId);
    try {
      return await this.startMissingWorktree({ taskId, branch }, known);
    } finally {
      release();
    }
  }

  private async startTask({
    taskId,
    known,
    after,
  }: {
    taskId: string;
    known: RestoreRunAggregate | null;
    after: Promise<unknown> | null;
  }): Promise<RestoredTaskResponseDto> {
    const sessionId = await this.sessionToResume(taskId);
    if (known === null && !(await this.tasks.isArchived(taskId))) {
      return { task: await this.tasks.restore(taskId), sessionId };
    }
    this.outcomes.delete(taskId);
    const at = this.clock.now();
    const kind = "task";
    known?.restart({ sessionId, at, kind, base: null });
    const run =
      known ??
      RestoreRunAggregate.start({ taskId, sessionId, at, kind, base: null });
    await this.runs.save(run);
    const task = await this.tasks
      .restore(taskId)
      .catch(async (error: unknown) => {
        await this.runner.close(run);
        throw error;
      });
    this.outcomes.set(taskId, this.runner.run(run, { branch: "kept", after }));
    return { task, sessionId };
  }

  private async startMissingWorktree(
    { taskId, branch }: StartWorktreeInput,
    known: RestoreRunAggregate | null,
  ): Promise<RestoredTaskResponseDto> {
    if (await this.tasks.isArchived(taskId)) {
      throw new ArgumentInvalidException("the task is archived", {
        metadata: { taskId },
      });
    }
    const sessionId = await this.sessionToResume(taskId);
    if (known === null && !(await this.presence.isMissing(taskId))) {
      return { task: await this.tasks.restore(taskId), sessionId };
    }
    const base =
      branch === "new-from-base"
        ? (await this.presence.missing(taskId)).branch.base
        : null;
    this.outcomes.delete(taskId);
    const at = this.clock.now();
    const kind = branch === "kept" ? "worktree" : "new-worktree";
    known?.restart({ sessionId, at, kind, base });
    const run =
      known ?? RestoreRunAggregate.start({ taskId, sessionId, at, kind, base });
    await this.runs.save(run);
    const task = await this.turnedOff(taskId).catch(async (error: unknown) => {
      await this.runner.close(run);
      throw error;
    });
    const after = this.archiveRuns.teardownSettled(taskId);
    this.outcomes.set(taskId, this.runner.run(run, { branch, after }));
    return { task, sessionId };
  }

  public async isLive(taskId: string): Promise<boolean> {
    return (await this.known(taskId))?.isLive() === true;
  }

  public async stop(taskId: string): Promise<void> {
    this.outcomes.delete(taskId);
    await this.runner.interrupt(taskId);
  }

  public async load(): Promise<void> {
    try {
      const runs = await this.runs.findAll();
      await Promise.all(
        runs.map((run) =>
          run.survivesRestart(this.clock.now())
            ? this.runs.save(run)
            : this.runs.delete(run),
        ),
      );
    } finally {
      this.loaded = true;
    }
  }

  public async snapshot(
    taskId: string,
  ): Promise<RestoreRunSnapshotResponseDto> {
    const shown = this.stream.snapshot(taskId);
    if (shown !== null && !this.showsOrphan(taskId, shown)) {
      return shown;
    }
    const run = await this.known(taskId);
    if (run !== null) {
      this.stream.publish(taskId, await this.runner.present(run));
    } else if (shown !== null) {
      this.stream.publish(taskId, null);
    }
    return this.stream.snapshot(taskId) ?? { run: null, next: 0 };
  }

  public watch(
    input: WatchRestoreInput,
    options: WatchRestoreOptions,
  ): AsyncGenerator<RestoreRunSnapshotResponseDto> {
    return this.stream.watch(input, options);
  }

  public async settled(taskId: string): Promise<RestoreOutcome> {
    const outcome = this.outcomes.get(taskId);
    if (outcome !== undefined) {
      return outcome;
    }
    const run = await this.known(taskId);
    return run?.hasFailed() === true
      ? { outcome: "failed", step: run.step, conflict: null, lostDocuments: [] }
      : { outcome: "none", conflict: null, lostDocuments: [] };
  }

  private async known(taskId: string): Promise<RestoreRunAggregate | null> {
    const run = await this.runs.getById(taskId);
    return this.loaded ? this.runner.failIfOrphaned(run) : run;
  }

  private showsOrphan(
    taskId: string,
    shown: RestoreRunSnapshotResponseDto,
  ): boolean {
    return (
      this.loaded &&
      shown.run?.failure === null &&
      !this.runner.isRunning(taskId)
    );
  }

  private async turnedOff(
    taskId: string,
  ): Promise<RestoredTaskResponseDto["task"]> {
    await this.tasks.turnOff(taskId);
    return this.tasks.restore(taskId);
  }

  private async sessionToResume(taskId: string): Promise<string | null> {
    const sessions = await this.sessions.forTasks([taskId]);
    return sessions.get(taskId)?.[0]?.id ?? null;
  }
}

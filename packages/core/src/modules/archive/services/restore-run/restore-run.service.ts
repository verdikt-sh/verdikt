import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnModuleInit,
} from "@nestjs/common";
import { settledOrAborted } from "@repo/core/libs/async/settled-or-aborted";
import {
  ARCHIVE_RUN_REPOSITORY,
  type ArchiveRunRepositoryPort,
} from "@repo/core/modules/archive/database/archive-run/archive-run.repository.port";
import {
  RESTORE_RUN_REPOSITORY,
  type RestoreRunRepositoryPort,
} from "@repo/core/modules/archive/database/restore-run/restore-run.repository.port";
import type { RestoreRunAggregate } from "@repo/core/modules/archive/domain/restore-run/restore-run.aggregate";
import type { RestoreFailure } from "@repo/core/modules/archive/domain/restore-run/restore-run.types";
import { RestoreRunMapper } from "@repo/core/modules/archive/mappers/restore-run.mapper";
import type {
  AwaitRestoreResponseDto,
  RestoreEnd,
} from "@repo/core/modules/archive/queries/await-restore/await-restore.response.dto";
import type { RestoreRunResponseDto } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.response.dto";
import { MovedDocumentsService } from "@repo/core/modules/archive/services/moved-documents/moved-documents.service";
import { RestoreWatchService } from "@repo/core/modules/archive/services/restore-run/restore-watch.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  type FailedDocument,
  type RecreateWorktreeInput,
  type UncommittedConflict,
  type WorktreeRecreation,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export type RestoreOutcome = AwaitRestoreResponseDto;

export type RecreateBranch = RecreateWorktreeInput["branch"];

export interface RestoreRunOptions {
  branch: RecreateBranch;
  after: Promise<unknown> | null;
}

interface RestoreStepsOptions extends RestoreRunOptions {
  signal: AbortSignal;
  noteConflict: (conflict: UncommittedConflict | null) => void;
}

interface LiveRestore {
  stop: AbortController;
  done: Promise<RestoreOutcome>;
}

function failureOf(
  recreation: WorktreeRecreation,
  branch: string,
): RestoreFailure | null {
  if (recreation.kind === "recreated") {
    return null;
  }
  if (recreation.kind === "already-registered") {
    return recreation.branch === branch
      ? null
      : { cause: "path-occupied", detail: null };
  }
  if (recreation.kind === "branch-elsewhere") {
    return { cause: "branch-elsewhere", detail: recreation.path };
  }
  if (recreation.kind === "branch-ambiguous") {
    return { cause: "branch-unavailable", detail: null };
  }
  if (recreation.kind === "no-worktree") {
    return { cause: "unknown", detail: null };
  }
  return { cause: recreation.kind, detail: null };
}

@Injectable()
export class RestoreRunService
  implements BeforeApplicationShutdown, OnModuleInit
{
  readonly #mapper = new RestoreRunMapper();
  private readonly logger: LoggerPort;
  private readonly shutdown = new AbortController();
  private readonly live = new Map<string, LiveRestore>();
  private readonly reserved = new Map<string, number>();

  public constructor(
    @Inject(RESTORE_RUN_REPOSITORY)
    private readonly runs: RestoreRunRepositoryPort,
    @Inject(ARCHIVE_RUN_REPOSITORY)
    private readonly archiveRuns: ArchiveRunRepositoryPort,
    private readonly watch: RestoreWatchService,
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly tasks: TaskService,
    private readonly scripts: ScriptService,
    private readonly sessions: SessionService,
    private readonly ports: PortService,
    private readonly sync: SyncService,
    private readonly moved: MovedDocumentsService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "archive" });
  }

  public onModuleInit(): void {
    this.flows.waitsForTasksWith(async (taskId) => {
      const run = await this.runs.getById(taskId);
      return run !== null && !run.hasWorktreeBack();
    });
  }

  public beforeApplicationShutdown(): void {
    this.shutdown.abort();
  }

  public run(
    run: RestoreRunAggregate,
    options: RestoreRunOptions,
  ): Promise<RestoreOutcome> {
    const stop = new AbortController();
    const done = this.finish(run, { ...options, stopped: stop.signal }).finally(
      () => {
        if (this.live.get(run.taskId)?.done === done) {
          this.live.delete(run.taskId);
        }
      },
    );
    this.live.set(run.taskId, { stop, done });
    return done;
  }

  public isRunning(taskId: string): boolean {
    return this.live.has(taskId) || this.reserved.has(taskId);
  }

  public reserve(taskId: string): () => void {
    this.reserved.set(taskId, (this.reserved.get(taskId) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      const left = (this.reserved.get(taskId) ?? 1) - 1;
      if (left === 0) {
        this.reserved.delete(taskId);
      } else {
        this.reserved.set(taskId, left);
      }
    };
  }

  public async failIfOrphaned(
    run: RestoreRunAggregate | null,
  ): Promise<RestoreRunAggregate | null> {
    if (run === null || !run.isLive() || this.isRunning(run.taskId)) {
      return run;
    }
    this.logger.warn("a live restore run no runner holds is interrupted", {
      taskId: run.taskId,
      step: run.step,
    });
    await this.failed(run, { cause: "interrupted", detail: null });
    return run;
  }

  public async interrupt(taskId: string): Promise<void> {
    const release = this.reserve(taskId);
    try {
      const live = this.live.get(taskId);
      if (live !== undefined) {
        live.stop.abort();
        await live.done;
      }
      const run = await this.runs.getById(taskId);
      if (run !== null) {
        if (await this.lacksKeptDocuments(run)) {
          await this.putBackBeforeLeaving(taskId);
        }
        await this.close(run);
      }
    } finally {
      release();
    }
  }

  public async close(run: RestoreRunAggregate): Promise<void> {
    await this.runs.delete(run);
    this.watch.publish(run.taskId, null);
  }

  public async present(
    run: RestoreRunAggregate,
  ): Promise<RestoreRunResponseDto> {
    const [worktrees, folder, port] = await Promise.all([
      this.worktrees.forTasks([run.taskId]),
      this.worktrees.taskFolderOf(run.taskId),
      this.ports.find(run.taskId),
    ]);
    const worktree = worktrees.get(run.taskId);
    const path = worktree?.path ?? "";
    const response = this.#mapper.toResponse(run, {
      worktree: {
        path,
        shown: path === "" ? "" : this.scripts.shown(path),
        branch: worktree?.branch ?? "",
      },
      folder: folder ?? "",
      port: port?.base ?? null,
    });
    const { failure } = response;
    return failure?.cause === "branch-elsewhere" && failure.detail !== null
      ? {
          ...response,
          failure: { ...failure, detail: this.scripts.shown(failure.detail) },
        }
      : response;
  }

  private async finish(
    run: RestoreRunAggregate,
    { stopped, ...options }: RestoreRunOptions & { stopped: AbortSignal },
  ): Promise<RestoreOutcome> {
    const signal = AbortSignal.any([stopped, this.shutdown.signal]);
    let conflict: UncommittedConflict | null = null;
    const noteConflict = (noted: UncommittedConflict | null): void => {
      conflict = noted;
    };
    const end = await this.ended(run, { ...options, signal, noteConflict });
    const lostDocuments = this.moved.takeLost(run.taskId);
    return { ...end, conflict, lostDocuments };
  }

  private async ended(
    run: RestoreRunAggregate,
    options: RestoreStepsOptions,
  ): Promise<RestoreEnd> {
    try {
      return await this.steps(run, options);
    } catch (error) {
      if (options.signal.aborted) {
        return { outcome: "none" };
      }
      this.logger.error("an archived task could not be restored", {
        taskId: run.taskId,
        step: run.step,
        err: error,
      });
      return this.failed(run, { cause: "unknown", detail: null });
    }
  }

  private async steps(
    run: RestoreRunAggregate,
    { branch, after, signal, noteConflict }: RestoreStepsOptions,
  ): Promise<RestoreEnd> {
    await this.publish(run);
    await settledOrAborted(after, signal);
    signal.throwIfAborted();
    await this.forgetArchiveRun(run.taskId);
    if (!(await this.moved.bringBack(run.taskId))) {
      return this.failed(run, { cause: "documents-on-server", detail: null });
    }
    signal.throwIfAborted();
    const failure = await this.recreate(run.taskId, branch);
    if (failure !== null) {
      return this.failed(run, failure);
    }
    const { taskId } = run;
    const { state } = await this.flows.unfinishedRunNeeds(taskId);
    const back = await this.worktrees.putBackUncommitted({ taskId, state });
    if (back.kind === "failed") {
      return this.failed(run, {
        cause: "uncommitted-not-put-back",
        detail: null,
      });
    }
    noteConflict(back.conflict);
    if (!(await this.worktrees.bringLanesBack(run.taskId))) {
      return this.failed(run, { cause: "flow-not-back", detail: null });
    }
    signal.throwIfAborted();
    await this.reach(run, "documents");
    run.putBack(await this.putBackDocuments(run.taskId), this.clock.now());
    await this.moved.settle(run.taskId);
    signal.throwIfAborted();
    if (!(await this.flows.bringRunsBack(run.taskId, signal))) {
      signal.throwIfAborted();
      return this.failed(run, { cause: "flow-not-back", detail: null });
    }
    signal.throwIfAborted();
    await this.reach(run, "launch");
    const end = await this.scripts.launchEnded(run.taskId, {
      signal,
      start: () => this.turnOn(run.taskId),
    });
    if (end === "off") {
      await this.close(run);
      return { outcome: "none" };
    }
    await this.reach(run, "resume");
    await this.resume(run, signal);
    signal.throwIfAborted();
    const { worktree } = await this.present(run);
    await this.close(run);
    return { outcome: "done", path: worktree.path, shown: worktree.shown };
  }

  private async recreate(
    taskId: string,
    branch: RecreateBranch,
  ): Promise<RestoreFailure | null> {
    const repoRoot = await this.repoRootOf(taskId);
    if (repoRoot === null) {
      return { cause: "repo-missing", detail: null };
    }
    const recreation = await this.worktrees.recreate({
      taskId,
      repoRoot,
      branch,
      codeComes: () => this.flows.codeComes(taskId),
    });
    const kept = (await this.worktrees.forTasks([taskId])).get(taskId);
    const failure = failureOf(recreation, kept?.branch ?? "");
    return failure?.cause === "branch-missing"
      ? {
          ...failure,
          detail: await this.worktrees.uncommittedCopyOf({ taskId, repoRoot }),
        }
      : failure;
  }

  private async putBackDocuments(taskId: string): Promise<number | null> {
    const fetched = await this.sync.putBackDocuments(taskId);
    const kept = await this.worktrees.putBackDocuments(taskId);
    this.assertAllBack(taskId, kept?.failed ?? []);
    const prompt = await this.sessions.firstPromptOf(taskId);
    const written = await this.worktrees.restoreTaskFile({ taskId, prompt });
    if (kept === null && fetched === null) {
      return written ? 1 : null;
    }
    const paths = new Set([
      ...(kept?.putBack ?? []),
      ...(kept?.alreadyThere ?? []),
      ...(fetched ?? []),
    ]);
    return paths.size + (written ? 1 : 0);
  }

  private async putBackBeforeLeaving(taskId: string): Promise<void> {
    const kept = await this.worktrees.putBackDocuments(taskId);
    const failed = kept?.failed ?? [];
    this.assertAllBack(
      taskId,
      failed.filter(({ reason }) => reason === "unwritable"),
    );
    if (failed.length > 0) {
      this.logger.error("a kept copy that cannot be read was set aside", {
        taskId,
        paths: failed.map(({ path }) => path),
        aside: await this.worktrees.setKeptAside(taskId),
      });
    }
  }

  private assertAllBack(
    taskId: string,
    failed: readonly FailedDocument[],
  ): void {
    if (failed.length > 0) {
      this.logger.error("kept documents of a task could not be put back", {
        taskId,
        failed,
      });
      throw new Error("the kept documents of a task are not all back");
    }
  }

  private async turnOn(taskId: string): Promise<void> {
    if (!(await this.tasks.turnOn(taskId))) {
      await this.scripts.run(taskId, "launch");
    }
  }

  private async resume(
    run: RestoreRunAggregate,
    signal: AbortSignal,
  ): Promise<void> {
    if (run.sessionId === null) {
      return;
    }
    try {
      const broughtBack = this.sessions.bringConversationBack(run.sessionId);
      await settledOrAborted(broughtBack, signal);
      if (signal.aborted) {
        return;
      }
      await broughtBack;
      if (await this.flows.reopensSession(run.sessionId)) {
        await this.sessions.turn(run.sessionId, "on");
      }
    } catch (error) {
      this.logger.error("the session of a restored task could not be resumed", {
        taskId: run.taskId,
        sessionId: run.sessionId,
        err: error,
      });
    }
  }

  private async reach(
    run: RestoreRunAggregate,
    step: RestoreRunAggregate["step"],
  ): Promise<void> {
    run.advance(step, this.clock.now());
    await this.runs.save(run);
    await this.publish(run);
  }

  private async failed(
    run: RestoreRunAggregate,
    failure: RestoreFailure,
  ): Promise<RestoreEnd> {
    try {
      run.fail(failure, this.clock.now());
      await this.runs.save(run);
      await this.publish(run);
    } catch (error) {
      this.logger.error("the failure of a restore could not be written", {
        taskId: run.taskId,
        err: error,
      });
    }
    return { outcome: "failed", step: run.step };
  }

  private async lacksKeptDocuments({
    taskId,
    step,
  }: RestoreRunAggregate): Promise<boolean> {
    if ((await this.archiveRuns.getById(taskId)) !== null) {
      return false;
    }
    if (step === "documents") {
      return (await this.worktrees.folderOf(taskId)) === "present";
    }
    return (
      step === "worktree" &&
      (await this.worktrees.taskFolderPresence(taskId)) === "present"
    );
  }

  private async publish(run: RestoreRunAggregate): Promise<void> {
    this.watch.publish(run.taskId, await this.present(run));
  }

  private async forgetArchiveRun(taskId: string): Promise<void> {
    const left = await this.archiveRuns.getById(taskId);
    if (left !== null) {
      await this.archiveRuns.delete(left);
    }
  }

  private async repoRootOf(taskId: string): Promise<string | null> {
    const place = await this.worktrees.placeOf(taskId);
    const repoId = place?.repoId ?? null;
    if (repoId === null) {
      return place?.path ?? null;
    }
    try {
      return (await this.repos.get(repoId)).root;
    } catch (error) {
      if (error instanceof RepoGoneException) {
        return null;
      }
      throw error;
    }
  }
}

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type { RestoredSessionResponseDto } from "@repo/core/modules/archive/commands/restore-session/restore-session.response.dto";
import type { RestoredTaskResponseDto } from "@repo/core/modules/archive/commands/restore-task/restore-task.response.dto";
import {
  ARCHIVE_RUN_REPOSITORY,
  type ArchiveRunRepositoryPort,
} from "@repo/core/modules/archive/database/archive-run/archive-run.repository.port";
import { ArchiveRunAggregate } from "@repo/core/modules/archive/domain/archive-run/archive-run.aggregate";
import type { RestoreRunSnapshotResponseDto } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.response.dto";
import type { WorktreePresenceResponseDto } from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.response.dto";
import {
  type ArchiveOutcome,
  ArchiveRunService,
} from "@repo/core/modules/archive/services/archive-run/archive-run.service";
import type { RestoreOutcome } from "@repo/core/modules/archive/services/restore-run/restore-run.service";
import type {
  WatchRestoreInput,
  WatchRestoreOptions,
} from "@repo/core/modules/archive/services/restore-run/restore-watch.service";
import {
  RestoreService,
  type StartWorktreeInput,
} from "@repo/core/modules/archive/services/restore-run/restore.service";
import { UnattendedArchiveService } from "@repo/core/modules/archive/services/unattended-archive/unattended-archive.service";
import { WorktreePresenceService } from "@repo/core/modules/archive/services/worktree-presence/worktree-presence.service";
import {
  AutomationService,
  type UnattendedArchiver,
} from "@repo/core/modules/automation/automation.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { SessionTaskArchivedException } from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  type SessionPlace,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export type { ArchiveOutcome };

type ArchivedTask = "archived" | "refused" | "sessions-on";

const PRESENT: WorktreePresenceResponseDto = { kind: "present" };

@Injectable()
export class ArchiveService
  implements OnModuleInit, OnApplicationBootstrap, UnattendedArchiver
{
  readonly #queue = new KeyedQueue();
  private readonly logger: LoggerPort;
  private readonly cleaning = new Map<string, Promise<ArchiveOutcome>>();
  private ready: Promise<void> = Promise.resolve();

  public constructor(
    @Inject(ARCHIVE_RUN_REPOSITORY)
    private readonly runs: ArchiveRunRepositoryPort,
    private readonly runner: ArchiveRunService,
    private readonly restores: RestoreService,
    private readonly presence: WorktreePresenceService,
    private readonly unattended: UnattendedArchiveService,
    private readonly tasks: TaskService,
    private readonly sessions: SessionService,
    private readonly documents: DocumentService,
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly automations: AutomationService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "archive" });
  }

  public onModuleInit(): void {
    this.automations.archiveRunsWith(this);
  }

  public onApplicationBootstrap(): void {
    this.ready = this.load().catch((error: unknown) => {
      this.logger.error("the interrupted archives could not be read", {
        err: error,
      });
    });
  }

  public whenReady(): Promise<void> {
    return this.ready;
  }

  public async archive(taskId: string): Promise<void> {
    await this.ready;
    return this.#queue.run(taskId, async () => {
      await this.restores.stop(taskId);
      await this.putAway(taskId);
    });
  }

  public async archiveUnattended(
    taskId: string,
    isStillWanted: () => Promise<boolean>,
  ): Promise<boolean> {
    await this.ready;
    return this.#queue.run(taskId, async () => {
      if (
        (await this.restores.isLive(taskId)) ||
        !(await this.unattended.needsNobody(taskId)) ||
        !(await isStillWanted())
      ) {
        return false;
      }
      return this.putAway(taskId);
    });
  }

  public async settled(taskId: string): Promise<ArchiveOutcome> {
    await this.ready;
    await this.#queue.run(taskId, () => Promise.resolve());
    const cleaning = this.cleaning.get(taskId);
    if (cleaning !== undefined) {
      return cleaning;
    }
    const run = await this.runs.getById(taskId);
    if (run === null) {
      return "done";
    }
    if (run.failure === null) {
      this.logger.warn("an archive run ended with no failure written", {
        taskId,
      });
    }
    return "failed";
  }

  public async restore(taskId: string): Promise<RestoredTaskResponseDto> {
    await this.ready;
    return this.#queue.run(taskId, () =>
      this.restores.start(taskId, this.cleaning.get(taskId) ?? null),
    );
  }

  public async restoreWorktree(
    input: StartWorktreeInput,
  ): Promise<RestoredTaskResponseDto> {
    await this.ready;
    return this.#queue.run(input.taskId, () =>
      this.restores.startWorktree(input),
    );
  }

  public async worktreePresence(
    taskId: string,
  ): Promise<WorktreePresenceResponseDto> {
    if (!(await this.presence.isMissing(taskId))) {
      return PRESENT;
    }
    if (
      (await this.tasks.isArchived(taskId)) ||
      (await this.restores.isLive(taskId))
    ) {
      return PRESENT;
    }
    return this.presence.missing(taskId);
  }

  public async restoreSession(
    place: SessionPlace,
  ): Promise<RestoredSessionResponseDto> {
    await this.ready;
    return this.#queue.run(place.taskId, async () => {
      if (await this.tasks.isArchived(place.taskId)) {
        throw new SessionTaskArchivedException(
          "the task of this session is archived",
          { metadata: { ...place } },
        );
      }
      return this.sessions.restore(place);
    });
  }

  public async restoreRun(
    taskId: string,
  ): Promise<RestoreRunSnapshotResponseDto> {
    await this.ready;
    return this.restores.snapshot(taskId);
  }

  public watchRestore(
    input: WatchRestoreInput,
    options: WatchRestoreOptions = {},
  ): AsyncGenerator<RestoreRunSnapshotResponseDto> {
    return this.restores.watch(input, options);
  }

  public async restoreSettled(taskId: string): Promise<RestoreOutcome> {
    await this.ready;
    await this.#queue.run(taskId, () => Promise.resolve());
    return this.restores.settled(taskId);
  }

  private async putAway(taskId: string): Promise<boolean> {
    const previous = this.cleaning.get(taskId) ?? null;
    if (await this.tasks.isArchived(taskId)) {
      return false;
    }
    const documentCount = await this.documents.archivableCount(taskId);
    const run = ArchiveRunAggregate.start({
      taskId,
      repoRoot: await this.repoRootOf(taskId),
      at: this.clock.now(),
    });
    await this.runs.save(run);
    const archived = await this.archiveTask(run, documentCount);
    if (archived === "refused") {
      await this.runs.delete(run);
      return false;
    }
    void this.track(
      taskId,
      archived === "sessions-on"
        ? this.failOnSessionsAfter(previous, run)
        : this.cleanAfter(previous, run),
    );
    return true;
  }

  private async archiveTask(
    run: ArchiveRunAggregate,
    documents: number | null,
  ): Promise<ArchivedTask> {
    try {
      return (await this.tasks.archive(run.taskId, { documents }))
        ? "archived"
        : "refused";
    } catch (error) {
      const archived = await this.tasks.isArchived(run.taskId).catch(() => {
        throw error;
      });
      if (!archived) {
        await this.runs.delete(run);
        throw error;
      }
      try {
        await this.sessions.turnOffAll(run.taskId);
      } catch (again) {
        this.logger.error("an archived task could not turn off its sessions", {
          taskId: run.taskId,
          err: again,
        });
        return "sessions-on";
      }
      return "archived";
    }
  }

  private async failOnSessionsAfter(
    previous: Promise<ArchiveOutcome> | null,
    run: ArchiveRunAggregate,
  ): Promise<ArchiveOutcome> {
    await previous?.catch(() => undefined);
    try {
      run.fail("sessions", this.clock.now());
      await this.runs.save(run);
    } catch (error) {
      this.logger.error("the end of an archive could not be written", {
        taskId: run.taskId,
        err: error,
      });
    }
    return "failed";
  }

  private async load(): Promise<void> {
    try {
      const runs = await this.runs.findAll();
      await Promise.all(runs.map((run) => this.loadOne(run)));
    } finally {
      await this.restores.load();
    }
  }

  private async loadOne(run: ArchiveRunAggregate): Promise<void> {
    let archived: boolean;
    try {
      archived = await this.tasks.isArchived(run.taskId);
      if (!archived) {
        await this.runs.delete(run);
      }
    } catch (error) {
      this.logger.error("an interrupted archive could not be read", {
        taskId: run.taskId,
        err: error,
      });
      return;
    }
    if (archived) {
      void this.track(run.taskId, this.resume(run));
    }
  }

  private async resume(run: ArchiveRunAggregate): Promise<ArchiveOutcome> {
    return (await this.sessionsOff(run)) ? this.runner.resume(run) : "failed";
  }

  private async sessionsOff(run: ArchiveRunAggregate): Promise<boolean> {
    if (run.failure !== "sessions") {
      return true;
    }
    try {
      await this.sessions.turnOffAll(run.taskId);
      return true;
    } catch (error) {
      this.logger.error("an archived task could not turn off its sessions", {
        taskId: run.taskId,
        err: error,
      });
      return false;
    }
  }

  private async cleanAfter(
    previous: Promise<ArchiveOutcome> | null,
    run: ArchiveRunAggregate,
  ): Promise<ArchiveOutcome> {
    if (previous !== null) {
      await previous.catch(() => undefined);
      try {
        await this.runs.save(run);
      } catch (error) {
        this.logger.error("an archive run could not be written again", {
          taskId: run.taskId,
          err: error,
        });
      }
    }
    return this.runner.clean(run);
  }

  private track(
    taskId: string,
    cleaning: Promise<ArchiveOutcome>,
  ): Promise<ArchiveOutcome> {
    const tracked = cleaning.finally(() => {
      if (this.cleaning.get(taskId) === tracked) {
        this.cleaning.delete(taskId);
      }
    });
    this.cleaning.set(taskId, tracked);
    return tracked;
  }

  private async repoRootOf(taskId: string): Promise<string | null> {
    const place = await this.worktrees.repoPlaceOf(taskId);
    if (place === null) {
      return null;
    }
    try {
      return (await this.repos.get(place.repoId)).root;
    } catch (error) {
      if (error instanceof RepoGoneException) {
        return null;
      }
      throw error;
    }
  }
}

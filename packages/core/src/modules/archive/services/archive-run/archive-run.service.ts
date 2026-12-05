import { setTimeout as delay } from "node:timers/promises";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import {
  ARCHIVE_RUN_REPOSITORY,
  type ArchiveRunRepositoryPort,
} from "@repo/core/modules/archive/database/archive-run/archive-run.repository.port";
import type { ArchiveRunAggregate } from "@repo/core/modules/archive/domain/archive-run/archive-run.aggregate";
import {
  ARCHIVE_RUN_TIMINGS,
  type ArchiveRunTimings,
} from "@repo/core/modules/archive/services/archive-run/archive-run.config";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskPanelService } from "@repo/core/modules/task-panel/task-panel.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export type ArchiveOutcome = "done" | "failed";

type StepsResult =
  | { kind: "done" }
  | { kind: "failed"; failure: string }
  | { kind: "stopped" };

interface CleanSteps {
  run: ArchiveRunAggregate;
  resumed: boolean;
  outsidePaths: readonly string[] | null;
}

@Injectable()
export class ArchiveRunService implements BeforeApplicationShutdown {
  private readonly logger: LoggerPort;
  private readonly shutdown = new AbortController();

  public constructor(
    @Inject(ARCHIVE_RUN_REPOSITORY)
    private readonly runs: ArchiveRunRepositoryPort,
    private readonly scripts: ScriptService,
    private readonly documents: DocumentService,
    private readonly worktrees: WorktreeService,
    private readonly ports: PortService,
    private readonly repos: RepoService,
    private readonly sessions: SessionService,
    private readonly taskPanels: TaskPanelService,
    private readonly clock: ClockService,
    @Inject(ARCHIVE_RUN_TIMINGS) private readonly timings: ArchiveRunTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "archive" });
  }

  public beforeApplicationShutdown(): void {
    this.shutdown.abort();
  }

  public clean(
    run: ArchiveRunAggregate,
    outsidePaths: readonly string[],
  ): Promise<ArchiveOutcome> {
    return this.finish({ run, resumed: false, outsidePaths });
  }

  public resume(run: ArchiveRunAggregate): Promise<ArchiveOutcome> {
    return this.finish({ run, resumed: true, outsidePaths: null });
  }

  public async teardownSettled(taskId: string): Promise<void> {
    const bound = new AbortController();
    const signal = AbortSignal.any([bound.signal, this.shutdown.signal]);
    const settled = await Promise.race([
      this.scripts.settled(taskId).then(() => true),
      delay(this.timings.teardownMs, false, { signal }).catch(() => true),
    ]);
    bound.abort();
    if (!settled) {
      await this.scripts.stop(taskId);
    }
  }

  private async finish(input: CleanSteps): Promise<ArchiveOutcome> {
    const { run } = input;
    let result: StepsResult;
    try {
      result = await this.steps(input);
    } catch (error) {
      this.logger.error(
        "the worktree of an archived task could not be cleaned",
        {
          taskId: run.taskId,
          err: error,
        },
      );
      result = { kind: "failed", failure: "unknown" };
    }
    if (result.kind === "stopped") {
      return "failed";
    }
    if (result.kind === "done") {
      await this.forget(run);
      return "done";
    }
    try {
      run.fail(result.failure, this.clock.now());
      await this.runs.save(run);
    } catch (error) {
      this.logger.error("the end of an archive could not be written", {
        taskId: run.taskId,
        err: error,
      });
    }
    return "failed";
  }

  private async forget(run: ArchiveRunAggregate): Promise<void> {
    try {
      await this.ports.release(run.taskId);
      await this.sessions.forgetScreens(run.taskId);
      await this.taskPanels.forgetTask(run.taskId);
      await this.runs.delete(run);
    } catch (error) {
      this.logger.error("a cleaned archive run could not be closed", {
        taskId: run.taskId,
        err: error,
      });
    }
  }

  private async steps({
    run,
    resumed,
    outsidePaths,
  }: CleanSteps): Promise<StepsResult> {
    if (run.step === "teardown") {
      if (resumed) {
        await this.scripts.run(run.taskId, "teardown");
      }
      await this.teardownSettled(run.taskId);
      if (this.shutdown.signal.aborted) {
        return { kind: "stopped" };
      }
      run.reach("documents", this.clock.now());
      await this.runs.save(run);
    }
    if (run.step === "documents") {
      const paths =
        outsidePaths ??
        (await this.documents.archivable(run.taskId)).outsidePaths;
      if (!(await this.keptEveryDocument(run.taskId, paths))) {
        return { kind: "failed", failure: "documents" };
      }
      if (this.shutdown.signal.aborted) {
        return { kind: "stopped" };
      }
      run.reach("removal", this.clock.now());
      await this.runs.save(run);
    }
    return this.remove(run);
  }

  private async keptEveryDocument(
    taskId: string,
    outsidePaths: readonly string[],
  ): Promise<boolean> {
    const folder = await this.worktrees.taskFolderOf(taskId);
    const paths = folder === null ? outsidePaths : [folder, ...outsidePaths];
    if (paths.length === 0) {
      return true;
    }
    const kept = await this.worktrees.keepDocuments({ taskId, paths });
    const unreadable = (kept?.skipped ?? []).filter(
      (skipped) => skipped.reason === "unreadable",
    );
    if (unreadable.length > 0) {
      this.logger.error("documents of an archived task could not be read", {
        taskId,
        paths: unreadable.map((skipped) => skipped.path),
      });
    }
    return unreadable.length === 0;
  }

  private async remove(run: ArchiveRunAggregate): Promise<StepsResult> {
    const repoRoot = run.repoRoot ?? (await this.repoRootOf(run.taskId));
    if (typeof repoRoot !== "string") {
      return repoRoot;
    }
    const removal = await this.worktrees.remove({
      taskId: run.taskId,
      repoRoot,
      discardUncommitted: true,
    });
    return removal.stopped === null || removal.stopped === "no-worktree"
      ? { kind: "done" }
      : { kind: "failed", failure: removal.stopped };
  }

  private async repoRootOf(taskId: string): Promise<string | StepsResult> {
    const place = await this.worktrees.placeOf(taskId);
    if (place === null) {
      return { kind: "done" };
    }
    try {
      return (await this.repos.get(place.repoId)).root;
    } catch (error) {
      if (error instanceof RepoGoneException) {
        return { kind: "failed", failure: "repo-missing" };
      }
      throw error;
    }
  }
}

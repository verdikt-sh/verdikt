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
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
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
}

@Injectable()
export class ArchiveRunService implements BeforeApplicationShutdown {
  private readonly logger: LoggerPort;
  private readonly shutdown = new AbortController();

  public constructor(
    @Inject(ARCHIVE_RUN_REPOSITORY)
    private readonly runs: ArchiveRunRepositoryPort,
    private readonly flows: FlowService,
    private readonly scripts: ScriptService,
    private readonly worktrees: WorktreeService,
    private readonly ports: PortService,
    private readonly repos: RepoService,
    private readonly sessions: SessionService,
    private readonly taskPanels: TaskPanelService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "archive" });
  }

  public beforeApplicationShutdown(): void {
    this.shutdown.abort();
  }

  public clean(run: ArchiveRunAggregate): Promise<ArchiveOutcome> {
    return this.finish({ run, resumed: false });
  }

  public resume(run: ArchiveRunAggregate): Promise<ArchiveOutcome> {
    return this.finish({ run, resumed: true });
  }

  public async teardownSettled(taskId: string): Promise<void> {
    await this.scripts.teardownEnded(taskId, { signal: this.shutdown.signal });
  }

  private async finish(input: CleanSteps): Promise<ArchiveOutcome> {
    const { run } = input;
    await this.worktrees.whenMade(run.taskId, this.shutdown.signal);
    if (this.shutdown.signal.aborted) {
      return "failed";
    }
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

  private async steps({ run, resumed }: CleanSteps): Promise<StepsResult> {
    const { signal } = this.shutdown;
    if (!(await this.flows.putRunsAway(run.taskId, { resumed, signal }))) {
      return signal.aborted
        ? { kind: "stopped" }
        : { kind: "failed", failure: "flow-runs" };
    }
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
      if (!(await this.keptEveryDocument(run.taskId))) {
        return { kind: "failed", failure: "documents" };
      }
      const { taskId } = run;
      const { state } = await this.flows.unfinishedRunNeeds(taskId);
      if (!(await this.worktrees.keepUncommitted({ taskId, state }))) {
        return { kind: "failed", failure: "uncommitted" };
      }
      if (this.shutdown.signal.aborted) {
        return { kind: "stopped" };
      }
      run.reach("removal", this.clock.now());
      await this.runs.save(run);
    }
    return this.remove(run);
  }

  private async keptEveryDocument(taskId: string): Promise<boolean> {
    const folder = await this.worktrees.taskFolderOf(taskId);
    if (folder === null) {
      return true;
    }
    const kept = await this.worktrees.keepDocuments({
      taskId,
      paths: [folder],
    });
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
    const { taskId } = run;
    const { runIds } = await this.flows.unfinishedRunNeeds(taskId);
    if (!(await this.worktrees.clearLanes({ taskId, runIds, repoRoot }))) {
      return { kind: "failed", failure: "lanes" };
    }
    const removal = await this.worktrees.remove({
      taskId: run.taskId,
      repoRoot,
      discardUncommitted: true,
    });
    if (removal.stopped !== null && removal.stopped !== "no-worktree") {
      return { kind: "failed", failure: removal.stopped };
    }
    return { kind: "done" };
  }

  private async repoRootOf(taskId: string): Promise<string | StepsResult> {
    const place = await this.worktrees.repoPlaceOf(taskId);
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

import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  type FinishedOccurrencesInput,
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { OccurrenceViewService } from "@repo/core/modules/automation/services/occurrence-view/occurrence-view.service";
import { ShownTaskService } from "@repo/core/modules/automation/services/shown-task/shown-task.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FlowService,
  type TaskRunView,
} from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";

export interface UnattendedArchiver {
  archiveUnattended: (
    taskId: string,
    isStillWanted: () => Promise<boolean>,
  ) => Promise<boolean>;
}

function isOver({ status }: TaskRunView): boolean {
  return status === "success" || status === "failed" || status === "canceled";
}

@Injectable()
export class OccurrenceArchiveService {
  readonly #turns = new KeyedQueue();
  private readonly logger: LoggerPort;
  private archiver: UnattendedArchiver | null = null;

  public constructor(
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly views: OccurrenceViewService,
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
    private readonly shown: ShownTaskService,
    private readonly notice: AutomationNoticeService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "automation" });
  }

  public archiveWith(archiver: UnattendedArchiver): void {
    this.archiver = archiver;
  }

  public async archiveFinished(
    finished?: FinishedOccurrencesInput,
  ): Promise<void> {
    const { archiver } = this;
    if (archiver === null) {
      return;
    }
    try {
      const found = await this.occurrences.findToArchive(finished);
      await Promise.all(
        found.map((occurrence) => this.archive(occurrence, archiver)),
      );
    } catch (error) {
      this.logger.warn("the finished runs could not be read", { err: error });
    }
  }

  public async noteArchivedUnseen(): Promise<void> {
    try {
      const found = await this.occurrences.findNeverArchived();
      const places = await this.tasks.placesOf(
        found.map(({ taskId }) => taskId),
      );
      await this.noteArchived(
        found
          .map(({ taskId }) => taskId)
          .filter((taskId) => places.get(taskId) === "archived"),
      );
    } catch (error) {
      this.logger.warn("the archived runs could not be noted", { err: error });
    }
  }

  public noteArchived(taskIds: readonly string[]): Promise<void> {
    return this.occurrences.markArchived(taskIds, this.clock.now());
  }

  private archive(
    occurrence: OccurrenceAggregate,
    archiver: UnattendedArchiver,
  ): Promise<void> {
    const { taskId, automationId } = occurrence;
    return this.#turns.run(taskId, async () => {
      try {
        if (
          (await this.isOverAndLeft(occurrence)) &&
          (await archiver.archiveUnattended(taskId, () =>
            this.isOverAndLeft(occurrence),
          ))
        ) {
          await this.noteArchived([taskId]);
          this.notice.archived(automationId, taskId);
        }
      } catch (error) {
        this.logger.warn("a finished run could not be archived", {
          taskId,
          err: error,
        });
      }
    });
  }

  private async isOverAndLeft({
    id,
    taskId,
  }: OccurrenceAggregate): Promise<boolean> {
    if (this.shown.isShown(taskId)) {
      return false;
    }
    const [occurrence] = await this.occurrences.findToArchive({
      automationIds: [],
      taskIds: [taskId],
    });
    if (occurrence === undefined) {
      return false;
    }
    const [states, runs, busy] = await Promise.all([
      this.views.statesOf([occurrence]),
      this.flows.taskRuns([taskId]),
      this.sessions.busyIn(taskId),
    ]);
    const state = states.get(id);
    return (
      state?.task === "live" &&
      busy === null &&
      !this.shown.isShown(taskId) &&
      (state.status === "done"
        ? runs.every(isOver)
        : state.status === "failed" && this.isLeftFailed(runs))
    );
  }

  private isLeftFailed(runs: readonly TaskRunView[]): boolean {
    const left = runs.filter((run) => !isOver(run));
    return (
      left.length === 0 ||
      (left.length === 1 && left.every(({ stop }) => stop?.kind === "failed"))
    );
  }
}

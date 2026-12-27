import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  type FinishedOccurrencesInput,
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { OccurrenceSettlement } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { OccurrenceArchiveService } from "@repo/core/modules/automation/services/occurrence-archive/occurrence-archive.service";
import {
  OccurrenceViewService,
  type RunState,
} from "@repo/core/modules/automation/services/occurrence-view/occurrence-view.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { TaskRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/task-run-changed.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TaskActivityChangedEvent } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskRestoredEvent } from "@repo/core/modules/task/domain/task/task-restored.event";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import { WorktreeFailedEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-failed.event";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";

const NONE_FINISHED: FinishedOccurrencesInput = {
  automationIds: [],
  taskIds: [],
};

type RunEvent =
  | FlowRunEndedEvent
  | FlowStepFailedEvent
  | TaskActivityChangedEvent
  | TaskRestoredEvent
  | TaskRunChangedEvent
  | TaskSavedEvent
  | WorktreeFailedEvent
  | WorktreeReadyEvent;

function tasksOf(event: RunEvent): readonly string[] {
  if ("taskIds" in event) {
    return event.taskIds;
  }
  return ["props" in event ? event.props.taskId : event.taskId];
}

@EventsHandler(
  FlowRunEndedEvent,
  FlowStepFailedEvent,
  TaskActivityChangedEvent,
  TaskRestoredEvent,
  TaskRunChangedEvent,
  TaskSavedEvent,
  WorktreeFailedEvent,
  WorktreeReadyEvent,
)
@Injectable()
export class OccurrenceResultService implements IEventHandler<RunEvent> {
  readonly #turns = new KeyedQueue();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly views: OccurrenceViewService,
    private readonly notice: AutomationNoticeService,
    private readonly archives: OccurrenceArchiveService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "automation" });
  }

  public async handle(event: RunEvent): Promise<void> {
    const endedAt = event instanceof FlowRunEndedEvent ? event.props.at : null;
    const taskIds = tasksOf(event);
    const settled = await this.settled(taskIds, async () => {
      if (event instanceof TaskRestoredEvent) {
        await this.archives.noteArchived(taskIds);
      }
      return this.settle(
        await this.occurrences.findOfTasks(taskIds),
        endedAt ?? this.clock.now(),
      );
    });
    void this.archives.archiveFinished(settled);
  }

  public async settleOf(taskId: string): Promise<void> {
    const settled = await this.settled([taskId], async () =>
      this.settle(
        await this.occurrences.findOfTasks([taskId]),
        this.clock.now(),
      ),
    );
    void this.archives.archiveFinished(settled);
  }

  public async settleUnsettled(): Promise<void> {
    const left = await this.occurrences.findUnsettled();
    const taskIds = left.map(({ taskId }) => taskId);
    await this.settled(taskIds, async () =>
      this.settle(
        await this.occurrences.findOfTasks(taskIds),
        this.clock.now(),
      ),
    );
  }

  private async settled(
    taskIds: readonly string[],
    work: () => Promise<FinishedOccurrencesInput>,
  ): Promise<FinishedOccurrencesInput> {
    try {
      return await this.#turns.runAll(taskIds, work);
    } catch (error) {
      this.logger.warn("the results of runs could not be written", {
        err: error,
      });
      return NONE_FINISHED;
    }
  }

  private async settle(
    found: readonly OccurrenceAggregate[],
    at: Date,
  ): Promise<FinishedOccurrencesInput> {
    const started = found.filter(({ state }) => state === "started");
    if (started.length === 0) {
      return NONE_FINISHED;
    }
    const states = await this.views.statesOf(started);
    const changed = started.filter((occurrence) => {
      const state = states.get(occurrence.id) ?? null;
      return (
        state !== null &&
        !state.kept &&
        occurrence.settled(this.settlementOf(state, at), at)
      );
    });
    await this.occurrences.save(changed);
    await this.archives.noteArchived(
      started
        .filter(({ id }) => states.get(id)?.task === "archived")
        .map(({ taskId }) => taskId),
    );
    for (const automationId of new Set(
      started.map((occurrence) => occurrence.automationId),
    )) {
      this.notice.changed(automationId);
    }
    return {
      automationIds: changed
        .filter(({ result }) => result === "success")
        .map(({ automationId }) => automationId),
      taskIds: started.map(({ taskId }) => taskId),
    };
  }

  private settlementOf(
    { status, failedStep }: RunState,
    endedAt: Date,
  ): OccurrenceSettlement | null {
    switch (status) {
      case "done":
        return { result: "success", endedAt, failedStep: null };
      case "failed":
        return { result: "failed", endedAt, failedStep };
      case "canceled":
        return { result: "canceled", endedAt, failedStep: null };
      case "working":
      case "waiting":
      case "interrupted":
      default:
        return null;
    }
  }
}

import { Inject, Injectable } from "@nestjs/common";
import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { FailedStep } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import type { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import { toTriggerEventResponse } from "@repo/core/modules/automation/mappers/trigger-event.mapper";
import type {
  OccurrenceResponseDto,
  OccurrenceStatus,
  RunStatusView,
} from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  type TaskActivity,
  TaskActivityService,
} from "@repo/core/modules/task-activity/task-activity.service";
import {
  type TaskPlace,
  TaskService,
} from "@repo/core/modules/task/task.service";
import {
  WorktreeService,
  type WorktreeView,
} from "@repo/core/modules/worktree/worktree.service";

export interface RunState {
  status: RunStatusView;
  kept: boolean;
  task: TaskPlace | null;
  step: number | null;
  steps: number | null;
  failedStep: FailedStep | null;
}

interface RunFacts {
  place: TaskPlace | null;
  activity: TaskActivity | null;
  worktree: WorktreeView | null;
}

interface OccurrenceFacts {
  state: RunState | null;
  question: string | null;
  event: TriggerEventAggregate | null;
}

const RESULT_STATUS = {
  success: "done",
  failed: "failed",
  canceled: "canceled",
} as const;

function isOver({ status }: RunState): boolean {
  return status === "done" || status === "failed" || status === "canceled";
}

@Injectable()
export class OccurrenceViewService {
  public constructor(
    @Inject(TRIGGER_EVENT_REPOSITORY)
    private readonly events: TriggerEventRepositoryPort,
    private readonly tasks: TaskService,
    private readonly activities: TaskActivityService,
    private readonly worktrees: WorktreeService,
    private readonly flows: FlowService,
  ) {}

  public async statesOf(
    occurrences: readonly OccurrenceAggregate[],
  ): Promise<Map<string, RunState>> {
    const started = occurrences.filter(({ state }) => state === "started");
    if (started.length === 0) {
      return new Map();
    }
    const taskIds = started.map(({ taskId }) => taskId);
    const [places, activities, worktrees] = await Promise.all([
      this.tasks.placesOf(taskIds),
      this.activities.ofTasks(taskIds),
      this.worktrees.forTasks(taskIds),
    ]);
    return new Map(
      started.map((occurrence) => [
        occurrence.id,
        this.stateOf(occurrence, {
          place: places.get(occurrence.taskId) ?? null,
          activity: activities.get(occurrence.taskId) ?? null,
          worktree: worktrees.get(occurrence.taskId) ?? null,
        }),
      ]),
    );
  }

  public async of(
    occurrences: readonly OccurrenceAggregate[],
  ): Promise<OccurrenceResponseDto[]> {
    const [states, events] = await Promise.all([
      this.statesOf(occurrences),
      this.eventsOf(occurrences),
    ]);
    const waiting = occurrences.filter(
      ({ id }) => states.get(id)?.status === "waiting",
    );
    const questions =
      waiting.length === 0
        ? new Map<string, string>()
        : await this.flows.openQuestionsOf(waiting.map(({ taskId }) => taskId));
    return occurrences.map((occurrence) =>
      this.viewOf(occurrence, {
        state: states.get(occurrence.id) ?? null,
        question: questions.get(occurrence.taskId) ?? null,
        event: events.get(occurrence.eventId ?? "") ?? null,
      }),
    );
  }

  private async eventsOf(
    occurrences: readonly OccurrenceAggregate[],
  ): Promise<Map<string, TriggerEventAggregate>> {
    const found = await this.events.findOf(
      occurrences.flatMap(({ eventId }) => eventId ?? []),
    );
    return new Map(found.map((event) => [event.id, event]));
  }

  private viewOf(
    occurrence: OccurrenceAggregate,
    { state, question, event }: OccurrenceFacts,
  ): OccurrenceResponseDto {
    const place = state?.task ?? null;
    return {
      id: occurrence.id,
      automationId: occurrence.automationId,
      automationName: occurrence.automationName,
      trigger: occurrence.trigger,
      event: event === null ? null : toTriggerEventResponse(event),
      scheduledFor: occurrence.scheduledFor,
      namedAt: occurrence.namedAt,
      status: this.statusOf(occurrence, state),
      skipReason: occurrence.skipReason,
      lateReason: occurrence.lateReason,
      missed: occurrence.missed,
      hold: occurrence.hold,
      task: place === null ? null : { id: occurrence.taskId, place },
      step: state?.step ?? null,
      steps: state?.steps ?? null,
      question,
      failedStep: state?.failedStep ?? null,
      startedAt: occurrence.startedAt,
      endedAt: state === null || isOver(state) ? occurrence.endedAt : null,
    };
  }

  private statusOf(
    { state }: OccurrenceAggregate,
    run: RunState | null,
  ): OccurrenceStatus {
    return state === "started" ? (run?.status ?? "working") : state;
  }

  private stateOf(
    { result, failedStep }: OccurrenceAggregate,
    { place, activity, worktree }: RunFacts,
  ): RunState {
    const flow = activity?.flow ?? null;
    const at = {
      task: place,
      step: flow === null ? null : Math.min(flow.index + 1, flow.count),
      steps: flow?.count ?? null,
    };
    if (place === null || (flow === null && result !== null)) {
      return {
        ...at,
        kept: result !== null,
        status: result === null ? "canceled" : RESULT_STATUS[result],
        failedStep,
      };
    }
    if (place === "live" && worktree?.status === "failed" && at.step === 1) {
      return { ...at, kept: false, status: "failed", failedStep: null };
    }
    const status = this.runStatusOf(activity);
    return {
      ...at,
      kept: false,
      status,
      failedStep:
        status === "failed" && flow !== null
          ? { number: flow.index + 1, name: flow.step }
          : null,
    };
  }

  private runStatusOf(activity: TaskActivity | null): RunStatusView {
    if (activity === null) {
      return "working";
    }
    switch (activity.flow?.status) {
      case "success":
        return "done";
      case "failed":
        return "failed";
      case "canceled":
        return "canceled";
      case "interrupted":
        return "interrupted";
      case "waiting":
      case "suspended":
        return "waiting";
      case "running":
        return activity.needsInput > 0 ? "waiting" : "working";
      case undefined:
      default:
        return "working";
    }
  }
}

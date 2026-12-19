import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-changed.event";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import { TaskRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/task-run-changed.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  TASK_ACTIVITY_REPOSITORY,
  type TaskActivityRepositoryPort,
} from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";
import { TaskActivityDomainService } from "@repo/core/modules/task-activity/domain/services/task-activity/task-activity.domain-service";
import { TaskActivityChangedEvent } from "@repo/core/modules/task-activity/domain/task-activity/task-activity-changed.event";
import { TaskActivitySavedEvent } from "@repo/core/modules/task-activity/domain/task-activity/task-activity-saved.event";
import {
  sameActivity,
  TaskActivityAggregate,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.aggregate";
import type { TaskActivity } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";
import { TaskActivityReadService } from "@repo/core/modules/task-activity/services/task-activity-read/task-activity-read.service";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import { TaskService } from "@repo/core/modules/task/task.service";

export const ACTIVITY_THROTTLE_MS = 3000;

type ActivityTrigger =
  | TaskSavedEvent
  | TaskRunChangedEvent
  | FlowStepStartedEvent
  | FlowRunChangedEvent;

interface Slot {
  timer: ReturnType<typeof setTimeout>;
  again: boolean;
}

@EventsHandler(
  TaskSavedEvent,
  TaskRunChangedEvent,
  FlowStepStartedEvent,
  FlowRunChangedEvent,
)
@Injectable()
export class TaskActivityRecorderService
  implements
    IEventHandler<ActivityTrigger>,
    OnApplicationBootstrap,
    BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly slots = new Map<string, Slot>();
  private readonly recordings = new Map<string, Promise<void>>();
  private readonly shown = new Map<string, TaskActivity>();
  private sessionTasks = new Map<string, string>();
  private readonly stop = new AbortController();
  private closed = false;

  public constructor(
    private readonly tasks: TaskService,
    private readonly sessions: SessionService,
    private readonly reader: TaskActivityReadService,
    @Inject(TASK_ACTIVITY_REPOSITORY)
    private readonly activities: TaskActivityRepositoryPort,
    private readonly rule: TaskActivityDomainService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task-activity" });
  }

  public onApplicationBootstrap(): void {
    void this.follow().catch((error: unknown) => {
      if (!this.closed) {
        this.logger.warn("the activity of tasks stopped following sessions", {
          err: error,
        });
      }
    });
  }

  public beforeApplicationShutdown(): void {
    this.closed = true;
    this.stop.abort();
    for (const { timer } of this.slots.values()) {
      clearTimeout(timer);
    }
    this.slots.clear();
  }

  public handle(event: ActivityTrigger): void {
    if (event instanceof FlowRunChangedEvent) {
      void this.sessionChanged(event.sessionId);
      return;
    }
    this.schedule(
      event instanceof FlowStepStartedEvent ? event.props.taskId : event.taskId,
    );
  }

  public schedule(taskId: string): void {
    if (this.closed) {
      return;
    }
    const slot = this.slots.get(taskId) ?? null;
    if (slot !== null) {
      slot.again = true;
      return;
    }
    const timer = setTimeout(() => {
      this.release(taskId);
    }, ACTIVITY_THROTTLE_MS);
    timer.unref();
    this.slots.set(taskId, { timer, again: false });
    const before = this.recordings.get(taskId) ?? Promise.resolve();
    const recording = before.then(() => this.recordLogged(taskId));
    this.recordings.set(taskId, recording);
    void recording.then(() => {
      if (this.recordings.get(taskId) === recording) {
        this.recordings.delete(taskId);
      }
    });
  }

  private async recordLogged(taskId: string): Promise<void> {
    try {
      await this.record(taskId);
    } catch (error: unknown) {
      this.logger.warn("the activity of a task could not be recorded", {
        err: error,
        taskId,
      });
    }
  }

  private release(taskId: string): void {
    const slot = this.slots.get(taskId) ?? null;
    this.slots.delete(taskId);
    if (slot?.again === true) {
      this.schedule(taskId);
    }
  }

  private async follow(): Promise<void> {
    await this.learnSessions();
    for (const taskId of new Set(this.sessionTasks.values())) {
      this.schedule(taskId);
    }
    for await (const { changes } of this.sessions.watchStatuses({
      signal: this.stop.signal,
    })) {
      for (const { sessionId } of changes) {
        await this.sessionChanged(sessionId);
      }
    }
  }

  private async sessionChanged(sessionId: string): Promise<void> {
    if (!this.sessionTasks.has(sessionId)) {
      await this.learnSessions();
    }
    const taskId = this.sessionTasks.get(sessionId) ?? null;
    if (taskId !== null) {
      this.schedule(taskId);
    }
  }

  private async learnSessions(): Promise<void> {
    const taskIds = (await this.tasks.summaries()).map(({ taskId }) => taskId);
    const byTask = await this.sessions.forTasks(taskIds);
    const learnt = new Map<string, string>();
    for (const [taskId, views] of byTask) {
      for (const { id } of views) {
        learnt.set(id, taskId);
      }
    }
    this.sessionTasks = learnt;
  }

  private async record(taskId: string): Promise<void> {
    const sharing = await this.tasks.sharingOf(taskId);
    const stored = await this.activities.getById(taskId);
    if (sharing === null) {
      this.shown.delete(taskId);
      if (stored === null || !stored.delete(this.clock.now())) {
        return;
      }
      await this.activities.save(stored);
      this.events.publish(new TaskActivitySavedEvent(taskId, stored.orgId));
      return;
    }
    const live = (await this.reader.liveOf([taskId])).get(taskId) ?? null;
    if (live === null) {
      return;
    }
    const before = this.shown.get(taskId) ?? null;
    const record = { ...sharing, shared: this.rule.shared(live) };
    const at = this.clock.now();
    const activity =
      stored ?? TaskActivityAggregate.record({ taskId, ...record, at });
    const changed = stored === null || stored.update(record, at);
    if (changed) {
      await this.activities.save(activity);
      this.events.publish(new TaskActivitySavedEvent(taskId, sharing.orgId));
    }
    this.shown.set(taskId, live);
    if (changed || before === null || !sameActivity(before, live)) {
      this.events.publish(new TaskActivityChangedEvent(taskId));
    }
  }
}

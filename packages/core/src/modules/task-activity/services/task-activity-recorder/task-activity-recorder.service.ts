import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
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
  type ActivityRecord,
  sameActivity,
  TaskActivityAggregate,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.aggregate";
import type { TaskActivity } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";
import { TaskActivityOwnerService } from "@repo/core/modules/task-activity/services/task-activity-owner/task-activity-owner.service";
import { TaskActivityReadService } from "@repo/core/modules/task-activity/services/task-activity-read/task-activity-read.service";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";

export const ACTIVITY_THROTTLE_MS = 3000;
export const ACTIVITY_SHOWN_MS = 50;
export const TASKS_PER_BATCH = 100;

type ActivityTrigger =
  | TaskSavedEvent
  | TaskRunChangedEvent
  | FlowStepStartedEvent
  | FlowRunChangedEvent
  | ToolQuestionOpenedEvent
  | ToolQuestionClosedEvent;

interface Reading {
  taskId: string;
  stored: TaskActivityAggregate | null;
  record: ActivityRecord;
}

interface Written {
  changed: readonly TaskActivityAggregate[];
  gone: ReadonlySet<string>;
}

interface Batch {
  taskIds: readonly string[];
  announced: ReadonlySet<string>;
}

interface Slot {
  timer: ReturnType<typeof setTimeout>;
  again: boolean;
}

@EventsHandler(
  TaskSavedEvent,
  TaskRunChangedEvent,
  FlowStepStartedEvent,
  FlowRunChangedEvent,
  ToolQuestionOpenedEvent,
  ToolQuestionClosedEvent,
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
  private readonly touched = new Set<string>();
  private readonly behind = new Set<string>();
  private readonly unshown = new Set<string>();
  private showing: ReturnType<typeof setTimeout> | null = null;
  private showDue = false;
  private recording: Promise<void> | null = null;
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
    private readonly owners: TaskActivityOwnerService,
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

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    this.stop.abort();
    for (const { timer } of this.slots.values()) {
      clearTimeout(timer);
    }
    this.slots.clear();
    clearTimeout(this.showing ?? undefined);
    await this.recording;
  }

  public handle(event: ActivityTrigger): void {
    if (event instanceof FlowRunChangedEvent) {
      void this.sessionChanged(event.sessionId);
      return;
    }
    if (
      event instanceof ToolQuestionOpenedEvent ||
      event instanceof ToolQuestionClosedEvent
    ) {
      this.schedule(event.props.caller.taskId);
      return;
    }
    if (event instanceof TaskSavedEvent) {
      for (const taskId of event.taskIds) {
        this.schedule(taskId);
      }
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
      this.showSoon(taskId);
      return;
    }
    this.openSlot(taskId, false);
    this.behind.delete(taskId);
    this.touched.add(taskId);
    this.wake();
  }

  private showSoon(taskId: string): void {
    this.unshown.add(taskId);
    this.showing ??= this.showTimer();
  }

  private showTimer(): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      this.showing = null;
      if (this.unshown.size > 0) {
        this.showing = this.showTimer();
        this.showDue = true;
        this.wake();
      }
    }, ACTIVITY_SHOWN_MS);
    timer.unref();
    return timer;
  }

  private openSlot(taskId: string, again: boolean): void {
    clearTimeout(this.slots.get(taskId)?.timer);
    const timer = setTimeout(() => {
      this.release(taskId);
    }, ACTIVITY_THROTTLE_MS);
    timer.unref();
    this.slots.set(taskId, { timer, again });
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
    const taskIds = [...new Set(this.sessionTasks.values())];
    for (const taskId of taskIds) {
      if (!this.touched.has(taskId)) {
        this.behind.add(taskId);
      }
    }
    this.wake();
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
      try {
        await this.learnSessions();
      } catch (error: unknown) {
        this.logger.warn("the task of a session could not be read", {
          err: error,
          sessionId,
        });
        return;
      }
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

  private wake(): void {
    if (this.recording !== null || this.closed || !this.isBehind()) {
      return;
    }
    this.recording = this.recordBatches().finally(() => {
      this.recording = null;
      this.wake();
    });
  }

  private isBehind(): boolean {
    return this.showDue || this.touched.size + this.behind.size > 0;
  }

  private async recordBatches(): Promise<void> {
    await Promise.resolve();
    while (this.isBehind() && !this.closed) {
      if (this.showDue) {
        await this.showUnshown();
      } else {
        await this.recordBatch(this.nextBatch());
      }
      await eventLoopTurn();
    }
  }

  private async showUnshown(): Promise<void> {
    const taskIds = [...this.unshown].slice(0, TASKS_PER_BATCH);
    for (const taskId of taskIds) {
      this.unshown.delete(taskId);
    }
    this.showDue = this.unshown.size > 0;
    try {
      this.announce(await this.reader.liveOf(taskIds));
    } catch (error: unknown) {
      if (!this.closed) {
        this.logger.warn("the activity of tasks could not be shown", {
          err: error,
        });
      }
    }
  }

  private nextBatch(): Batch {
    const taskIds = [...this.touched, ...this.behind].slice(0, TASKS_PER_BATCH);
    const announced = new Set(taskIds.filter((id) => this.touched.has(id)));
    for (const taskId of taskIds) {
      this.touched.delete(taskId);
      this.behind.delete(taskId);
      this.unshown.delete(taskId);
    }
    for (const taskId of announced) {
      this.openSlot(taskId, this.slots.get(taskId)?.again ?? false);
    }
    return { taskIds, announced };
  }

  private async recordBatch({ taskIds, announced }: Batch): Promise<void> {
    try {
      await this.record({ taskIds, announced });
    } catch (error: unknown) {
      if (this.closed) {
        return;
      }
      const [taskId] = taskIds;
      if (taskIds.length === 1 && taskId !== undefined) {
        this.logger.warn("the activity of a task could not be recorded", {
          err: error,
          taskId,
        });
        if (announced.has(taskId)) {
          this.showSoon(taskId);
        }
        return;
      }
      for (const each of taskIds) {
        await eventLoopTurn();
        if (this.stop.signal.aborted) {
          return;
        }
        await this.recordBatch({ taskIds: [each], announced });
      }
    }
  }

  private async record(batch: Batch): Promise<void> {
    const lives = await this.reader.liveOf(batch.taskIds);
    await this.owners.write(() => this.keep(batch, lives));
  }

  private async keep(
    { taskIds, announced }: Batch,
    lives: ReadonlyMap<string, TaskActivity>,
  ): Promise<void> {
    const { changed, gone } = await this.write(taskIds, lives);
    for (const [orgId, saved] of Map.groupBy(changed, (each) => each.orgId)) {
      this.events.publish(
        new TaskActivitySavedEvent(
          saved.map(({ id }) => id),
          orgId,
        ),
      );
    }
    this.announce(
      new Map(
        [...lives].filter(
          ([taskId]) => announced.has(taskId) && !gone.has(taskId),
        ),
      ),
    );
  }

  private async write(
    taskIds: readonly string[],
    lives: ReadonlyMap<string, TaskActivity>,
  ): Promise<Written> {
    const [sharings, kept] = await Promise.all([
      this.tasks.sharingsOf(taskIds),
      this.activities.findByIds(taskIds),
    ]);
    const stored = new Map(kept.map((activity) => [activity.id, activity]));
    const changed = taskIds.flatMap((taskId) => {
      const sharing = sharings.get(taskId) ?? null;
      if (sharing === null) {
        this.shown.delete(taskId);
        const left = stored.get(taskId) ?? null;
        return left?.delete(this.clock.now()) === true ? [left] : [];
      }
      const live = lives.get(taskId) ?? null;
      return live === null
        ? []
        : (this.changedBy({
            taskId,
            stored: stored.get(taskId) ?? null,
            record: { ...sharing, shared: this.rule.shared(live) },
          }) ?? []);
    });
    await this.activities.save(changed);
    return {
      changed,
      gone: new Set(taskIds.filter((taskId) => !sharings.has(taskId))),
    };
  }

  private changedBy({
    taskId,
    stored,
    record,
  }: Reading): TaskActivityAggregate | null {
    const at = this.clock.now();
    if (stored === null) {
      return TaskActivityAggregate.record({ taskId, ...record, at });
    }
    return stored.update(record, at) ? stored : null;
  }

  private announce(lives: ReadonlyMap<string, TaskActivity>): void {
    const news = [...lives].filter(([taskId, live]) => {
      const before = this.shown.get(taskId) ?? null;
      this.shown.set(taskId, live);
      return before === null || !sameActivity(before, live);
    });
    if (news.length > 0) {
      this.events.publish(
        new TaskActivityChangedEvent(news.map(([taskId]) => taskId)),
      );
    }
  }
}

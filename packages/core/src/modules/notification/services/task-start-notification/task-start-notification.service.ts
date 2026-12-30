import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type TaskStartFailure,
  TroubleTextDomainService,
} from "@repo/core/modules/notification/domain/services/trouble-text/trouble-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { ScriptRunFailedEvent } from "@repo/core/modules/script/domain/script-run/script-run-failed.event";
import { ScriptRunStartedEvent } from "@repo/core/modules/script/domain/script-run/script-run-started.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { CheckoutReadyEvent } from "@repo/core/modules/worktree/domain/worktree/checkout-ready.event";
import { WorktreeFailedEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-failed.event";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";

type StartEvent =
  | WorktreeFailedEvent
  | WorktreeReadyEvent
  | CheckoutReadyEvent
  | ScriptRunFailedEvent
  | ScriptRunStartedEvent;

interface StartNews {
  taskId: string;
  failed: TaskStartFailure | null;
}

function newsOf(event: StartEvent): StartNews | null {
  if (event instanceof ScriptRunFailedEvent) {
    const { taskId, script, failure, exitCode, signal } = event.props;
    return script === "launch"
      ? { taskId, failed: { kind: "launch", failure, exitCode, signal } }
      : null;
  }
  const { taskId } = event;
  if (event instanceof WorktreeFailedEvent) {
    return { taskId, failed: { kind: "worktree", failure: event.failure } };
  }
  return event instanceof ScriptRunStartedEvent && event.script !== "launch"
    ? null
    : { taskId, failed: null };
}

@EventsHandler(
  WorktreeFailedEvent,
  WorktreeReadyEvent,
  CheckoutReadyEvent,
  ScriptRunFailedEvent,
  ScriptRunStartedEvent,
)
@Injectable()
export class TaskStartNotificationService implements IEventHandler<StartEvent> {
  private readonly logger: LoggerPort;
  private readonly toldOf = new Set<string>();

  public constructor(
    private readonly tasks: TaskService,
    private readonly texts: TroubleTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: StartEvent): Promise<void> {
    const news = newsOf(event);
    if (news === null) {
      return;
    }
    const { taskId } = news;
    try {
      await this.delivery.inOrder(taskId, () => this.told(news));
    } catch (error) {
      this.logger.error("a task that did not start could not be told", {
        taskId,
        err: error,
      });
    }
  }

  private async told({ taskId, failed }: StartNews): Promise<void> {
    if (this.toldOf.delete(taskId)) {
      await this.delivery.clear({
        kind: "notification",
        id: this.texts.taskNotStartedId(taskId),
      });
    }
    if (
      failed === null ||
      !(await this.delivery.isWanted("task-not-started"))
    ) {
      return;
    }
    this.toldOf.add(taskId);
    const [task, sound] = await Promise.all([
      this.tasks.titleOf(taskId),
      this.delivery.sound(),
    ]);
    await this.delivery.deliver({
      event: "task-not-started",
      detail: null,
      ask: null,
      notification: this.texts.taskNotStarted({
        taskId,
        task: task ?? "",
        failed,
        sound,
      }),
    });
  }
}

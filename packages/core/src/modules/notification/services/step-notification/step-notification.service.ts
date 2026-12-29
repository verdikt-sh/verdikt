import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowRunInterruptedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-interrupted.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowStepHeldEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-held.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { NotificationEventName } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import type {
  Notification,
  ToldNotification,
} from "@repo/core/modules/notification/domain/notification/notification.types";
import {
  NotificationTextDomainService,
  type StepFailedText,
} from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { QuietTaskService } from "@repo/core/modules/notification/services/quiet-task/quiet-task.service";
import { TaskService } from "@repo/core/modules/task/task.service";

type StepEvent =
  | FlowStepSuspendedEvent
  | FlowBudgetReachedEvent
  | FlowStepFailedEvent
  | FlowStepHeldEvent
  | FlowRunInterruptedEvent
  | FlowRunEndedEvent;

@EventsHandler(
  FlowStepSuspendedEvent,
  FlowBudgetReachedEvent,
  FlowStepFailedEvent,
  FlowStepHeldEvent,
  FlowRunInterruptedEvent,
  FlowRunEndedEvent,
)
@Injectable()
export class StepNotificationService implements IEventHandler<StepEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly tasks: TaskService,
    private readonly flows: FlowService,
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    private readonly quietTasks: QuietTaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public handle(event: StepEvent): Promise<void> {
    return this.delivery.inOrder(event.props.runId, () => this.told(event));
  }

  private async told(event: StepEvent): Promise<void> {
    const { props } = event;
    if (
      event instanceof FlowStepFailedEvent ||
      event instanceof FlowRunInterruptedEvent
    ) {
      await this.delivery.clear({ kind: "failed-steps", runId: props.runId });
    }
    try {
      const name = await this.nameOf(event);
      if (!(await this.delivery.isWanted(name))) {
        return;
      }
      const [task, trail, item, sound] = await Promise.all([
        this.tasks.titleOf(props.taskId),
        this.flows.trailOf(props),
        event instanceof FlowStepFailedEvent
          ? this.flows.itemLabelOf(props)
          : null,
        this.delivery.sound(),
      ]);
      await this.delivery.deliver({
        event: name,
        notification: this.textOf(event, {
          task: task ?? "",
          trail,
          item,
          sound,
        }),
        ...askedBy(event),
      });
    } catch (error) {
      this.logger.error("a step notification could not be prepared", {
        runId: props.runId,
        seq: props.seq,
        err: error,
      });
    }
  }

  private async nameOf(event: StepEvent): Promise<NotificationEventName> {
    if (event instanceof FlowStepSuspendedEvent) {
      return "step-ask";
    }
    if (event instanceof FlowBudgetReachedEvent) {
      return "budget-reached";
    }
    if (event instanceof FlowStepFailedEvent) {
      return event.props.limit === null ? "flow-failed" : "flow-stuck";
    }
    if (event instanceof FlowStepHeldEvent) {
      return "flow-stuck";
    }
    if (event instanceof FlowRunInterruptedEvent) {
      return "flow-interrupted";
    }
    if (event.props.status === "failed") {
      return "flow-failed";
    }
    return (await this.quietTasks.isQuiet(event.props))
      ? "automation-finished"
      : "flow-finished";
  }

  private textOf(
    event: StepEvent,
    named: Pick<StepFailedText, "task" | "trail" | "item" | "sound">,
  ): Notification {
    if (event instanceof FlowBudgetReachedEvent) {
      return this.texts.budgetReached({ ...event.props, ...named });
    }
    if (event instanceof FlowStepFailedEvent) {
      return this.texts.stepFailed({ ...event.props, ...named });
    }
    if (event instanceof FlowStepHeldEvent) {
      return this.texts.stepHeld({ ...event.props, ...named });
    }
    if (event instanceof FlowRunInterruptedEvent) {
      return this.texts.runInterrupted({ ...event.props, ...named });
    }
    if (event instanceof FlowRunEndedEvent) {
      return this.texts.runEnded({ ...event.props, ...named });
    }
    return this.texts.stepSuspended({ ...event.props, ...named });
  }
}

function askedBy(event: StepEvent): Pick<ToldNotification, "detail" | "ask"> {
  if (event instanceof FlowStepSuspendedEvent) {
    const { runId, seq, choices, text } = event.props;
    return { detail: text, ask: { kind: "step", runId, seq, choices } };
  }
  return {
    detail: event instanceof FlowStepFailedEvent ? event.props.failure : null,
    ask: null,
  };
}

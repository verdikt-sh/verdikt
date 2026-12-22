import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { Notification } from "@repo/core/modules/notification/domain/notification/notification.types";
import {
  NotificationTextDomainService,
  type StepText,
} from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";

type StepEvent =
  | FlowStepSuspendedEvent
  | FlowBudgetReachedEvent
  | FlowStepFailedEvent
  | FlowRunEndedEvent;

@EventsHandler(
  FlowStepSuspendedEvent,
  FlowBudgetReachedEvent,
  FlowStepFailedEvent,
  FlowRunEndedEvent,
)
@Injectable()
export class StepNotificationService implements IEventHandler<StepEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly preferences: PreferenceService,
    private readonly tasks: TaskService,
    private readonly flows: FlowService,
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: StepEvent): Promise<void> {
    const { props } = event;
    try {
      if (!(await this.preferences.get(preferenceOf(event)))) {
        return;
      }
      const [task, trail, sound] = await Promise.all([
        this.tasks.titleOf(props.taskId),
        this.flows.trailOf(props),
        this.delivery.sound(),
      ]);
      await this.delivery.deliver(
        this.textOf(event, { task: task ?? "", trail, sound }),
      );
    } catch (error) {
      this.logger.error("a step notification could not be prepared", {
        runId: props.runId,
        seq: props.seq,
        err: error,
      });
    }
  }

  private textOf(
    event: StepEvent,
    named: Pick<StepText, "task" | "trail" | "sound">,
  ): Notification {
    if (event instanceof FlowBudgetReachedEvent) {
      return this.texts.budgetReached({ ...event.props, ...named });
    }
    if (event instanceof FlowStepFailedEvent) {
      return this.texts.stepFailed({ ...event.props, ...named });
    }
    if (event instanceof FlowRunEndedEvent) {
      return this.texts.runEnded({ ...event.props, ...named });
    }
    return this.texts.stepSuspended({ ...event.props, ...named });
  }
}

function preferenceOf(
  event: StepEvent,
): "notifyNeedsYou" | "notifyReplyFinished" {
  return event instanceof FlowRunEndedEvent && event.props.status === "success"
    ? "notifyReplyFinished"
    : "notifyNeedsYou";
}

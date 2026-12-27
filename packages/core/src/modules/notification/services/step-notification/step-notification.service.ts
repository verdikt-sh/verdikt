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
  type StepFailedText,
} from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { QuietTaskService } from "@repo/core/modules/notification/services/quiet-task/quiet-task.service";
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
    if (event instanceof FlowStepFailedEvent) {
      await this.delivery.clear({ kind: "failed-steps", runId: props.runId });
    }
    try {
      if (
        !(await this.preferences.get(preferenceOf(event))) ||
        (await this.endsQuietly(event))
      ) {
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
      await this.delivery.deliver(
        this.textOf(event, { task: task ?? "", trail, item, sound }),
      );
    } catch (error) {
      this.logger.error("a step notification could not be prepared", {
        runId: props.runId,
        seq: props.seq,
        err: error,
      });
    }
  }

  private async endsQuietly(event: StepEvent): Promise<boolean> {
    return (
      event instanceof FlowRunEndedEvent &&
      event.props.status === "success" &&
      (await this.quietTasks.isQuiet(event.props))
    );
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
    if (event instanceof FlowRunEndedEvent) {
      return this.texts.runEnded({ ...event.props, ...named });
    }
    return this.texts.stepSuspended({ ...event.props, ...named });
  }
}

function preferenceOf(event: StepEvent): "notifyNeedsYou" | "notifyFlows" {
  return event instanceof FlowStepFailedEvent ||
    event instanceof FlowRunEndedEvent
    ? "notifyFlows"
    : "notifyNeedsYou";
}

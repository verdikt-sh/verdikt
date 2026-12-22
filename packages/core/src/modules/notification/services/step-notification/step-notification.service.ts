import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";

type StepEvent = FlowStepSuspendedEvent | FlowBudgetReachedEvent;

@EventsHandler(FlowStepSuspendedEvent, FlowBudgetReachedEvent)
@Injectable()
export class StepNotificationService implements IEventHandler<StepEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly preferences: PreferenceService,
    private readonly tasks: TaskService,
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: StepEvent): Promise<void> {
    const { props } = event;
    try {
      if (!(await this.preferences.get("notifyNeedsYou"))) {
        return;
      }
      const [task, sound] = await Promise.all([
        this.tasks.titleOf(props.taskId),
        this.delivery.sound(),
      ]);
      await this.delivery.deliver(
        event instanceof FlowBudgetReachedEvent
          ? this.texts.budgetReached({
              ...event.props,
              task: task ?? "",
              sound,
            })
          : this.texts.stepSuspended({
              ...event.props,
              task: task ?? "",
              sound,
            }),
      );
    } catch (error) {
      this.logger.error("a step notification could not be prepared", {
        runId: props.runId,
        seq: props.seq,
        err: error,
      });
    }
  }
}

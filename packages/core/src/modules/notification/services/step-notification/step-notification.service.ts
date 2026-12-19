import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@EventsHandler(FlowStepSuspendedEvent)
@Injectable()
export class StepNotificationService implements IEventHandler<FlowStepSuspendedEvent> {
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

  public async handle({ props }: FlowStepSuspendedEvent): Promise<void> {
    try {
      if (!(await this.preferences.get("notifyNeedsYou"))) {
        return;
      }
      const [task, sound] = await Promise.all([
        this.tasks.titleOf(props.taskId),
        this.delivery.sound(),
      ]);
      await this.delivery.deliver(
        this.texts.stepSuspended({ ...props, task: task ?? "", sound }),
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

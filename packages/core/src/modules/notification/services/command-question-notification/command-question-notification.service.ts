import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { StepQuestionAskedEvent } from "@repo/core/modules/command-question/domain/command-question/step-question-asked.event";
import { StepQuestionClosedEvent } from "@repo/core/modules/command-question/domain/command-question/step-question-closed.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";

type StepQuestionEvent = StepQuestionAskedEvent | StepQuestionClosedEvent;

@EventsHandler(StepQuestionAskedEvent, StepQuestionClosedEvent)
@Injectable()
export class CommandQuestionNotificationService implements IEventHandler<StepQuestionEvent> {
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

  public async handle(event: StepQuestionEvent): Promise<void> {
    const { runId, seq } = event.props;
    try {
      await this.delivery.inOrder(runId, () => this.told(event));
    } catch (error) {
      this.logger.error("a step notification could not be prepared", {
        runId,
        seq,
        err: error,
      });
    }
  }

  private async told(event: StepQuestionEvent): Promise<void> {
    if (event instanceof StepQuestionClosedEvent) {
      await this.delivery.clear({
        kind: "notification",
        id: this.texts.suspendedId(event.props),
      });
      return;
    }
    const { props } = event;
    if (!(await this.preferences.get("notifyNeedsYou"))) {
      return;
    }
    const [task, trail, read, sound] = await Promise.all([
      this.tasks.titleOf(props.taskId),
      this.flows.trailOf(props),
      this.flows.runStep(props),
      this.delivery.sound(),
    ]);
    await this.delivery.deliver(
      this.texts.stepSuspended({
        ...props,
        waitsFor: "permission",
        text: props.request,
        task: task ?? "",
        flow: read?.run.flowName ?? "",
        trail,
        sound,
      }),
    );
  }
}

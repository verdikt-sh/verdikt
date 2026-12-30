import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { StepQuestionAskedEvent } from "@repo/core/modules/command-question/domain/command-question/step-question-asked.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { QuestionAskService } from "@repo/core/modules/notification/services/question-ask/question-ask.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@EventsHandler(StepQuestionAskedEvent)
@Injectable()
export class CommandQuestionNotificationService implements IEventHandler<StepQuestionAskedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly tasks: TaskService,
    private readonly flows: FlowService,
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    private readonly asks: QuestionAskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: StepQuestionAskedEvent): Promise<void> {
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

  private async told({ props }: StepQuestionAskedEvent): Promise<void> {
    const { runId, questionId, request } = props;
    const command = this.asks.ofCommand(questionId, request);
    if (command === null || !(await this.delivery.isWanted("tool-ask"))) {
      return;
    }
    const [task, trail, read, sound] = await Promise.all([
      this.tasks.titleOf(props.taskId),
      this.flows.trailOf(props),
      this.flows.runStep(props),
      this.delivery.sound(),
    ]);
    const { ask, detail, closed } = command;
    const id = this.texts.commandAskedId(props, questionId);
    await this.delivery.deliver({
      event: "tool-ask",
      detail,
      ask,
      notification: {
        ...this.texts.stepSuspended({
          ...props,
          waitsFor: "permission",
          text: request,
          task: task ?? "",
          flow: read?.run.flowName ?? "",
          trail,
          sound,
        }),
        id,
      },
    });
    void closed.then(() =>
      this.delivery.inOrder(runId, () =>
        this.delivery.clear({ kind: "notification", id }),
      ),
    );
  }
}

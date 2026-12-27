import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";
import type { ToolFlowCaller } from "@repo/core/modules/tool/tool.service";

type QuestionEvent = ToolQuestionOpenedEvent | ToolQuestionClosedEvent;

function stepOf({ runId, stepSeq }: ToolFlowCaller): {
  runId: string;
  seq: number;
} {
  return { runId, seq: stepSeq };
}

@EventsHandler(ToolQuestionOpenedEvent, ToolQuestionClosedEvent)
@Injectable()
export class ToolQuestionNotificationService implements IEventHandler<QuestionEvent> {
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

  public async handle(event: QuestionEvent): Promise<void> {
    const { caller, questionId } = event.props;
    const isOpened = event instanceof ToolQuestionOpenedEvent;
    try {
      if (caller.kind === "flow") {
        await this.delivery.inOrder(caller.runId, () =>
          isOpened
            ? this.told(caller, event.props.request)
            : this.cleared(this.texts.suspendedId(stepOf(caller))),
        );
      } else if (!isOpened) {
        await this.delivery.inOrder(questionId, () =>
          this.cleared(this.delivery.neededId(caller.sessionId, questionId)),
        );
      }
    } catch (error) {
      this.logger.error("the question of a tool could not be told", {
        questionId,
        err: error,
      });
    }
  }

  private cleared(id: string): Promise<void> {
    return this.delivery.clear({ kind: "notification", id });
  }

  private async told(
    { taskId, runId, stepSeq: seq, flow }: ToolFlowCaller,
    request: string,
  ): Promise<void> {
    if (!(await this.preferences.get("notifyNeedsYou"))) {
      return;
    }
    const [task, trail, sound] = await Promise.all([
      this.tasks.titleOf(taskId),
      this.flows.trailOf({ runId, seq }),
      this.delivery.sound(),
    ]);
    await this.delivery.deliver(
      this.texts.stepSuspended({
        taskId,
        runId,
        seq,
        flow,
        trail,
        sound,
        task: task ?? "",
        waitsFor: "approval",
        text: request,
      }),
    );
  }
}

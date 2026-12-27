import { Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";

type QuestionEvent = ToolQuestionOpenedEvent | ToolQuestionClosedEvent;

@EventsHandler(ToolQuestionOpenedEvent, ToolQuestionClosedEvent)
@Injectable()
export class SessionToolQuestionService implements IEventHandler<QuestionEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly status: SessionStatusService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session" });
  }

  public async handle(event: QuestionEvent): Promise<void> {
    const { questionId, caller } = event.props;
    if (caller.kind !== "agent") {
      return;
    }
    const { taskId, sessionId } = caller;
    const isOpen = event instanceof ToolQuestionOpenedEvent;
    try {
      await this.status.toolAsks(sessionId, { questionId, isOpen });
    } catch (error) {
      this.logger.warn("a session could not show what its tool asks", {
        sessionId,
        err: error,
      });
      return;
    }
    if (isOpen && this.status.isAskedByTool(sessionId, questionId)) {
      this.events.publish(
        new SessionInputNeededEvent(
          taskId,
          sessionId,
          "permission",
          event.props.request,
          questionId,
        ),
      );
    }
  }
}

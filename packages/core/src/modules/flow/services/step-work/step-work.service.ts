import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionPromptSubmittedEvent } from "@repo/core/modules/session/domain/session/session-prompt-submitted.event";

@EventsHandler(SessionPromptSubmittedEvent)
@Injectable()
export class StepWorkService implements IEventHandler<SessionPromptSubmittedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly flows: FlowService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public handle(event: SessionPromptSubmittedEvent): void {
    this.flows
      .workStarted(event.sessionId, event.stepIndex)
      .catch((error: unknown) => {
        this.logger.error("the run of a step could not go back to running", {
          sessionId: event.sessionId,
          err: error,
        });
      });
  }
}

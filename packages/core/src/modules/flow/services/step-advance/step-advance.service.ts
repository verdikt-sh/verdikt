import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { SessionReplyFailedEvent } from "@repo/core/modules/session/domain/session/session-reply-failed.event";

type ReplyEvent = SessionReplyEndedEvent | SessionReplyFailedEvent;

@EventsHandler(SessionReplyEndedEvent, SessionReplyFailedEvent)
@Injectable()
export class StepAdvanceService implements IEventHandler<ReplyEvent> {
  public constructor(
    private readonly flows: FlowService,
    private readonly control: FlowRunControlService,
    private readonly failures: FlowStepFailureService,
  ) {}

  public async handle(event: ReplyEvent): Promise<void> {
    const { sessionId, stepIndex } = event;
    try {
      await (event instanceof SessionReplyFailedEvent
        ? this.control.replyFailed(sessionId, stepIndex)
        : this.flows.replyEnded({
            sessionId,
            lastAssistantMessage: event.lastAssistantMessage,
            stepIndex,
          }));
    } catch (error) {
      await this.failures.failedIn({
        sessionId,
        reason: "The end of this step's reply could not be handled.",
        err: error,
      });
    }
  }
}

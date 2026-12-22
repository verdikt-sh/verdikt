import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { SessionPromptSubmittedEvent } from "@repo/core/modules/session/domain/session/session-prompt-submitted.event";

@EventsHandler(SessionPromptSubmittedEvent)
@Injectable()
export class StepWorkService implements IEventHandler<SessionPromptSubmittedEvent> {
  public constructor(
    private readonly flows: FlowService,
    private readonly failures: FlowStepFailureService,
  ) {}

  public async handle({
    sessionId,
    stepIndex,
  }: SessionPromptSubmittedEvent): Promise<void> {
    try {
      await this.flows.workStarted(sessionId, stepIndex);
    } catch (error) {
      await this.failures.failedIn({
        sessionId,
        reason: "The run could not follow the work of this step.",
        err: error,
      });
    }
  }
}

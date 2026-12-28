import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { ScriptDeclinedEvent } from "@repo/core/modules/script/domain/script-run/script-declined.event";
import { ScriptRunStartedEvent } from "@repo/core/modules/script/domain/script-run/script-run-started.event";

type ScriptAnsweredEvent = ScriptRunStartedEvent | ScriptDeclinedEvent;

const TRUST = "script.trust";

@EventsHandler(ScriptRunStartedEvent, ScriptDeclinedEvent)
@Injectable()
export class ScriptAnswerService implements IEventHandler<ScriptAnsweredEvent> {
  public constructor(private readonly questions: CommandQuestionService) {}

  public async handle(event: ScriptAnsweredEvent): Promise<void> {
    const { taskId, script } = event;
    const allowed = event instanceof ScriptRunStartedEvent;
    await this.questions.answeredElsewhere({
      procedure: TRUST,
      input: allowed
        ? { taskId, script, fingerprint: event.fingerprint }
        : { taskId, script },
      allowed,
    });
  }
}

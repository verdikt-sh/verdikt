import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";

@EventsHandler(SessionEndedEvent)
@Injectable()
export class QuestionWithdrawalService implements IEventHandler<SessionEndedEvent> {
  public constructor(private readonly questions: CommandQuestionService) {}

  public async handle({ taskId, sessionId }: SessionEndedEvent): Promise<void> {
    await this.questions.withdraw({ kind: "session", taskId, sessionId });
  }
}

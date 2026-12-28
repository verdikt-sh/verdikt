import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { AnswerCommandQuestionCommand } from "@repo/core/modules/command-question/commands/answer-command-question/answer-command-question.command";
import type { AnswerCommandQuestionResponseDto } from "@repo/core/modules/command-question/commands/answer-command-question/answer-command-question.response.dto";

@CommandHandler(AnswerCommandQuestionCommand)
@Injectable()
export class AnswerCommandQuestionCommandHandler implements ICommandHandler<AnswerCommandQuestionCommand> {
  public constructor(private readonly questions: CommandQuestionService) {}

  public execute({
    props: { questionId, ...answer },
  }: AnswerCommandQuestionCommand): Promise<AnswerCommandQuestionResponseDto> {
    return this.questions.answer(questionId, answer);
  }
}

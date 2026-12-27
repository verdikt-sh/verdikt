import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AnswerToolQuestionCommand } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.command";
import type { AnswerToolQuestionResponseDto } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@CommandHandler(AnswerToolQuestionCommand)
@Injectable()
export class AnswerToolQuestionCommandHandler implements ICommandHandler<AnswerToolQuestionCommand> {
  public constructor(private readonly tools: ToolService) {}

  public execute({
    props,
  }: AnswerToolQuestionCommand): Promise<AnswerToolQuestionResponseDto> {
    return this.tools.answer(props);
  }
}

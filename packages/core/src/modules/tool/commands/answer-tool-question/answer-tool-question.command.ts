import { Command } from "@nestjs/cqrs";
import type { AnswerToolQuestionResponseDto } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.response.dto";

export interface AnswerToolQuestionProps {
  questionId: string;
  answer: "yes" | "no";
  keepWhileEditing: boolean;
  secret: string | null;
}

export class AnswerToolQuestionCommand extends Command<AnswerToolQuestionResponseDto> {
  public constructor(public readonly props: AnswerToolQuestionProps) {
    super();
  }
}

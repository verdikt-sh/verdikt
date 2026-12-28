import { Command } from "@nestjs/cqrs";
import type { AnswerCommandQuestionResponseDto } from "@repo/core/modules/command-question/commands/answer-command-question/answer-command-question.response.dto";

export interface AnswerCommandQuestionProps {
  questionId: string;
  allowed: boolean;
  hidden: string | null;
  settled: boolean;
  published: string | null;
}

export class AnswerCommandQuestionCommand extends Command<AnswerCommandQuestionResponseDto> {
  public constructor(public readonly props: AnswerCommandQuestionProps) {
    super();
  }
}

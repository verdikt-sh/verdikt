import { AnswerCommandQuestionCommand } from "@repo/core/modules/command-question/commands/answer-command-question/answer-command-question.command";
import type { AnswerCommandQuestionResponseDto } from "@repo/core/modules/command-question/commands/answer-command-question/answer-command-question.response.dto";
import type {
  AnswerCommandQuestionInput,
  CommandQuestionAnswered,
} from "@repo/sdk/command-question";

export function toAnswerCommandQuestionCommand(
  input: AnswerCommandQuestionInput,
): AnswerCommandQuestionCommand {
  return new AnswerCommandQuestionCommand({
    questionId: input.questionId,
    allowed: input.allowed,
    hidden: input.hidden,
    settled: input.settled,
    published: input.published,
  });
}

export function toCommandQuestionAnswered(
  settlement: AnswerCommandQuestionResponseDto,
): CommandQuestionAnswered {
  return {
    outcome: settlement.outcome,
    message: settlement.message,
    data: settlement.data,
  };
}

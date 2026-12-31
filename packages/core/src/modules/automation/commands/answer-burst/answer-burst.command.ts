import { Command } from "@nestjs/cqrs";
import type { AnswerBurstInput } from "@repo/core/modules/automation/automation.service";
import type { AnswerBurstResponseDto } from "@repo/core/modules/automation/commands/answer-burst/answer-burst.response.dto";

export class AnswerBurstCommand extends Command<AnswerBurstResponseDto> {
  public constructor(public readonly props: AnswerBurstInput) {
    super();
  }
}

import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { AnswerBurstCommand } from "@repo/core/modules/automation/commands/answer-burst/answer-burst.command";
import type { AnswerBurstResponseDto } from "@repo/core/modules/automation/commands/answer-burst/answer-burst.response.dto";

@CommandHandler(AnswerBurstCommand)
@Injectable()
export class AnswerBurstCommandHandler implements ICommandHandler<AnswerBurstCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(command: AnswerBurstCommand): Promise<AnswerBurstResponseDto> {
    return this.automations.answerBurst(command.props);
  }
}

import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { TurnAutomationCommand } from "@repo/core/modules/automation/commands/turn-automation/turn-automation.command";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";

@CommandHandler(TurnAutomationCommand)
@Injectable()
export class TurnAutomationCommandHandler implements ICommandHandler<TurnAutomationCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: TurnAutomationCommand,
  ): Promise<AutomationDetailResponseDto | null> {
    return this.automations.turn(command.props);
  }
}

import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CreateAutomationCommand } from "@repo/core/modules/automation/commands/create-automation/create-automation.command";
import type { SavedAutomationResponseDto } from "@repo/core/modules/automation/commands/create-automation/create-automation.response.dto";

@CommandHandler(CreateAutomationCommand)
@Injectable()
export class CreateAutomationCommandHandler implements ICommandHandler<CreateAutomationCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: CreateAutomationCommand,
  ): Promise<SavedAutomationResponseDto> {
    return this.automations.create(command.props);
  }
}

import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import type { SavedAutomationResponseDto } from "@repo/core/modules/automation/commands/create-automation/create-automation.response.dto";
import { UpdateAutomationCommand } from "@repo/core/modules/automation/commands/update-automation/update-automation.command";

@CommandHandler(UpdateAutomationCommand)
@Injectable()
export class UpdateAutomationCommandHandler implements ICommandHandler<UpdateAutomationCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: UpdateAutomationCommand,
  ): Promise<SavedAutomationResponseDto> {
    return this.automations.update(command.props);
  }
}

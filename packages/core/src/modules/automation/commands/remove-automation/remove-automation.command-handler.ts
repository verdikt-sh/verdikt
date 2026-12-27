import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { RemoveAutomationCommand } from "@repo/core/modules/automation/commands/remove-automation/remove-automation.command";
import type { RemovedAutomationResponseDto } from "@repo/core/modules/automation/commands/remove-automation/remove-automation.response.dto";

@CommandHandler(RemoveAutomationCommand)
@Injectable()
export class RemoveAutomationCommandHandler implements ICommandHandler<RemoveAutomationCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: RemoveAutomationCommand,
  ): Promise<RemovedAutomationResponseDto> {
    return this.automations.remove(command.props.id);
  }
}

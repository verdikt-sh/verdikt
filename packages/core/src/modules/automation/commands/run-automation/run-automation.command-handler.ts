import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { RunAutomationCommand } from "@repo/core/modules/automation/commands/run-automation/run-automation.command";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

@CommandHandler(RunAutomationCommand)
@Injectable()
export class RunAutomationCommandHandler implements ICommandHandler<RunAutomationCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: RunAutomationCommand,
  ): Promise<OccurrenceResponseDto | null> {
    return this.automations.runNow(command.props.id);
  }
}

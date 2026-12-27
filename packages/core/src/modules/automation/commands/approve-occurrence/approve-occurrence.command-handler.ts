import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { ApproveOccurrenceCommand } from "@repo/core/modules/automation/commands/approve-occurrence/approve-occurrence.command";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

@CommandHandler(ApproveOccurrenceCommand)
@Injectable()
export class ApproveOccurrenceCommandHandler implements ICommandHandler<ApproveOccurrenceCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: ApproveOccurrenceCommand,
  ): Promise<OccurrenceResponseDto | null> {
    return this.automations.approve(command.props);
  }
}

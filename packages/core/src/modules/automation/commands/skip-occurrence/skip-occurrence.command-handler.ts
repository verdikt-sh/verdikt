import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { SkipOccurrenceCommand } from "@repo/core/modules/automation/commands/skip-occurrence/skip-occurrence.command";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

@CommandHandler(SkipOccurrenceCommand)
@Injectable()
export class SkipOccurrenceCommandHandler implements ICommandHandler<SkipOccurrenceCommand> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    command: SkipOccurrenceCommand,
  ): Promise<OccurrenceResponseDto | null> {
    return this.automations.skip(command.props.id);
  }
}

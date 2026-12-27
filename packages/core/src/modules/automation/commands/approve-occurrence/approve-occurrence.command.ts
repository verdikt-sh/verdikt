import { Command } from "@nestjs/cqrs";
import type { ApproveOccurrenceInput } from "@repo/core/modules/automation/automation.service";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

export class ApproveOccurrenceCommand extends Command<OccurrenceResponseDto | null> {
  public constructor(public readonly props: ApproveOccurrenceInput) {
    super();
  }
}

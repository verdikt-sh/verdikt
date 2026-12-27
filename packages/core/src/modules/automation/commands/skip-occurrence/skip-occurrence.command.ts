import { Command } from "@nestjs/cqrs";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

export class SkipOccurrenceCommand extends Command<OccurrenceResponseDto | null> {
  public constructor(public readonly props: { id: string }) {
    super();
  }
}

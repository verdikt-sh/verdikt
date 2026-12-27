import { Query } from "@nestjs/cqrs";
import type { ListOccurrencesInput } from "@repo/core/modules/automation/automation.service";
import type { OccurrencePageResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

export class ListOccurrencesQuery extends Query<OccurrencePageResponseDto> {
  public constructor(public readonly props: ListOccurrencesInput) {
    super();
  }
}

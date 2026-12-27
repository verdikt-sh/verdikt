import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { ListOccurrencesQuery } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.query";
import type { OccurrencePageResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

@QueryHandler(ListOccurrencesQuery)
@Injectable()
export class ListOccurrencesQueryHandler implements IQueryHandler<ListOccurrencesQuery> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    query: ListOccurrencesQuery,
  ): Promise<OccurrencePageResponseDto> {
    return this.automations.listOccurrences(query.props);
  }
}

import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListArchivedAutomationsQuery } from "@repo/core/modules/automation/queries/list-archived-automations/list-archived-automations.query";
import type { ListArchivedAutomationsResponseDto } from "@repo/core/modules/automation/queries/list-archived-automations/list-archived-automations.response.dto";
import { ArchivedOccurrenceService } from "@repo/core/modules/automation/services/archived-occurrence/archived-occurrence.service";

@QueryHandler(ListArchivedAutomationsQuery)
@Injectable()
export class ListArchivedAutomationsQueryHandler implements IQueryHandler<ListArchivedAutomationsQuery> {
  public constructor(private readonly archived: ArchivedOccurrenceService) {}

  public execute({
    props,
  }: ListArchivedAutomationsQuery): Promise<ListArchivedAutomationsResponseDto> {
    return this.archived.automations(props.search);
  }
}

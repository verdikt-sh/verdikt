import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListArchivedRunsQuery } from "@repo/core/modules/automation/queries/list-archived-runs/list-archived-runs.query";
import type { ArchivedRunResponseDto } from "@repo/core/modules/automation/queries/list-archived-runs/list-archived-runs.response.dto";
import { ArchivedOccurrenceService } from "@repo/core/modules/automation/services/archived-occurrence/archived-occurrence.service";

@QueryHandler(ListArchivedRunsQuery)
@Injectable()
export class ListArchivedRunsQueryHandler implements IQueryHandler<ListArchivedRunsQuery> {
  public constructor(private readonly archived: ArchivedOccurrenceService) {}

  public execute({
    props,
  }: ListArchivedRunsQuery): Promise<ArchivedRunResponseDto[]> {
    return this.archived.runs(props);
  }
}

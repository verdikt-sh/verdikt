import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { GetOccurrenceQuery } from "@repo/core/modules/automation/queries/get-occurrence/get-occurrence.query";
import type { OccurrenceDetailResponseDto } from "@repo/core/modules/automation/queries/get-occurrence/get-occurrence.response.dto";

@QueryHandler(GetOccurrenceQuery)
@Injectable()
export class GetOccurrenceQueryHandler implements IQueryHandler<GetOccurrenceQuery> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    query: GetOccurrenceQuery,
  ): Promise<OccurrenceDetailResponseDto | null> {
    return this.automations.getOccurrence(query.props.id);
  }
}

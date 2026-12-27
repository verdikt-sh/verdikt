import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { ListAutomationsQuery } from "@repo/core/modules/automation/queries/list-automations/list-automations.query";
import type { AutomationResponseDto } from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";

@QueryHandler(ListAutomationsQuery)
@Injectable()
export class ListAutomationsQueryHandler implements IQueryHandler<ListAutomationsQuery> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    query: ListAutomationsQuery,
  ): Promise<AutomationResponseDto[]> {
    return this.automations.list(query.props.orgId);
  }
}

import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { GetAutomationQuery } from "@repo/core/modules/automation/queries/get-automation/get-automation.query";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";

@QueryHandler(GetAutomationQuery)
@Injectable()
export class GetAutomationQueryHandler implements IQueryHandler<GetAutomationQuery> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(
    query: GetAutomationQuery,
  ): Promise<AutomationDetailResponseDto | null> {
    return this.automations.get(query.props.id);
  }
}

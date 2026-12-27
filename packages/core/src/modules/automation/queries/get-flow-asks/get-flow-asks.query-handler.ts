import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { GetFlowAsksQuery } from "@repo/core/modules/automation/queries/get-flow-asks/get-flow-asks.query";

@QueryHandler(GetFlowAsksQuery)
@Injectable()
export class GetFlowAsksQueryHandler implements IQueryHandler<GetFlowAsksQuery> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(query: GetFlowAsksQuery): Promise<number | null> {
    return this.automations.flowAsks(query.props);
  }
}

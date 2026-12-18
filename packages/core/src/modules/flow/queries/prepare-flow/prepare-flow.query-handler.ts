import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import {
  FlowService,
  type StartCheck,
} from "@repo/core/modules/flow/flow.service";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";

@QueryHandler(PrepareFlowQuery)
@Injectable()
export class PrepareFlowQueryHandler implements IQueryHandler<PrepareFlowQuery> {
  public constructor(private readonly flows: FlowService) {}

  public execute(query: PrepareFlowQuery): Promise<StartCheck> {
    return this.flows.prepare(query.props);
  }
}

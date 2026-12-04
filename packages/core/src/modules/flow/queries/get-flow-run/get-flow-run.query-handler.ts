import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";

@QueryHandler(GetFlowRunQuery)
@Injectable()
export class GetFlowRunQueryHandler implements IQueryHandler<GetFlowRunQuery> {
  public constructor(private readonly flows: FlowService) {}

  public execute(query: GetFlowRunQuery): Promise<FlowRunResponseDto | null> {
    return this.flows.run(query.props.sessionId);
  }
}

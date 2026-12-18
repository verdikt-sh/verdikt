import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunStepQuery } from "@repo/core/modules/flow/queries/get-flow-run-step/get-flow-run-step.query";
import type { FlowRunStepResponseDto } from "@repo/core/modules/flow/queries/get-flow-run-step/get-flow-run-step.response.dto";

@QueryHandler(GetFlowRunStepQuery)
@Injectable()
export class GetFlowRunStepQueryHandler implements IQueryHandler<GetFlowRunStepQuery> {
  public constructor(private readonly flows: FlowService) {}

  public execute(
    query: GetFlowRunStepQuery,
  ): Promise<FlowRunStepResponseDto | null> {
    return this.flows.runStep(query.props);
  }
}

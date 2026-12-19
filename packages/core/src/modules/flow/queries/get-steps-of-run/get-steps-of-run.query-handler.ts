import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetStepsOfRunQuery } from "@repo/core/modules/flow/queries/get-steps-of-run/get-steps-of-run.query";
import type { StepsOfRunResponseDto } from "@repo/core/modules/flow/queries/get-steps-of-run/get-steps-of-run.response.dto";

@QueryHandler(GetStepsOfRunQuery)
@Injectable()
export class GetStepsOfRunQueryHandler implements IQueryHandler<GetStepsOfRunQuery> {
  public constructor(private readonly flows: FlowService) {}

  public execute(
    query: GetStepsOfRunQuery,
  ): Promise<StepsOfRunResponseDto | null> {
    return this.flows.stepsOfRun(query.props.runId);
  }
}

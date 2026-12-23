import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PrepareStepTestQuery } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.query";
import type { PrepareStepTestResponseDto } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.response.dto";

@QueryHandler(PrepareStepTestQuery)
@Injectable()
export class PrepareStepTestQueryHandler implements IQueryHandler<PrepareStepTestQuery> {
  public constructor(private readonly flows: FlowService) {}

  public execute(
    query: PrepareStepTestQuery,
  ): Promise<PrepareStepTestResponseDto | null> {
    return this.flows.prepareStepTest(query.props);
  }
}

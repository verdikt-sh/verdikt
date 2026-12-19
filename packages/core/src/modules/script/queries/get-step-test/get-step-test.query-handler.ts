import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetStepTestQuery } from "@repo/core/modules/script/queries/get-step-test/get-step-test.query";
import type { GetStepTestResponseDto } from "@repo/core/modules/script/queries/get-step-test/get-step-test.response.dto";
import { StepTestService } from "@repo/core/modules/script/services/step-test/step-test.service";

@QueryHandler(GetStepTestQuery)
@Injectable()
export class GetStepTestQueryHandler implements IQueryHandler<GetStepTestQuery> {
  public constructor(private readonly tests: StepTestService) {}

  public execute({
    props,
  }: GetStepTestQuery): Promise<GetStepTestResponseDto | null> {
    return Promise.resolve(this.tests.get(props));
  }
}

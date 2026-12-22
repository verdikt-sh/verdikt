import { Query } from "@nestjs/cqrs";
import type { GetStepTestResponseDto } from "@repo/core/modules/script/queries/get-step-test/get-step-test.response.dto";

export interface GetStepTestProps {
  flowId: string;
  stepId: string;
}

export class GetStepTestQuery extends Query<GetStepTestResponseDto | null> {
  public constructor(public readonly props: GetStepTestProps) {
    super();
  }
}

import { Query } from "@nestjs/cqrs";
import type { PrepareStepTestResponseDto } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.response.dto";
import type { StepTestTarget } from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";

export class PrepareStepTestQuery extends Query<PrepareStepTestResponseDto | null> {
  public constructor(public readonly props: StepTestTarget) {
    super();
  }
}

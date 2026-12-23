import { Command } from "@nestjs/cqrs";
import type { StepTestTrustInput } from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";

export class TrustStepTestCommand extends Command<number> {
  public constructor(public readonly props: StepTestTrustInput) {
    super();
  }
}

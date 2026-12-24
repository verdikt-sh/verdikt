import type { StartCheck } from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import type { StepTestFrom } from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";

export interface StepTestInputResponseDto {
  name: string;
  value: string;
  secret: boolean;
}

export interface PrepareStepTestResponseDto {
  script: string;
  inputs: StepTestInputResponseDto[];
  argument: string;
  from: StepTestFrom;
  check: StartCheck;
}

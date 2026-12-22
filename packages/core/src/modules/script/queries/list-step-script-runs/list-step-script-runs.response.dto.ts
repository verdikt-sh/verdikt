import type { StepScriptRunRowResponseDto } from "@repo/core/modules/script/mappers/step-script-run.response.dto";

export interface ListStepScriptRunsResponseDto {
  runs: StepScriptRunRowResponseDto[];
}

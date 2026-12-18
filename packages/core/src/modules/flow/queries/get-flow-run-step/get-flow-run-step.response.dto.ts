import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";

export interface FlowRunStepResponseDto {
  run: FlowRunResponseDto;
  seq: number;
  taskId: string;
}

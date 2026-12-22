import type { StepTarget } from "@repo/core/modules/flow/flow.service";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";

export interface CreateTaskResponseDto extends TaskResponseDto {
  flowStep: StepTarget | null;
}

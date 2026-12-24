import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";

export interface FlowConversationTaskResponseDto extends CreateTaskResponseDto {
  flowId: string;
}

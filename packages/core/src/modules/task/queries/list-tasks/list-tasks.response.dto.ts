import type {
  FlowConversationView,
  ToolConversationView,
} from "@repo/core/modules/flow/flow.service";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";

export type {
  TaskResponseDto as ListTasksTaskDto,
  TaskSessionResponseDto as ListTasksSessionDto,
  TaskWorktreeResponseDto as ListTasksWorktreeDto,
} from "@repo/core/modules/task/mappers/task.response.dto";

export interface FlowConversationResponseDto extends Omit<
  FlowConversationView,
  "taskId"
> {
  task: TaskResponseDto;
}

export interface ToolConversationResponseDto extends Omit<
  ToolConversationView,
  "taskId"
> {
  task: TaskResponseDto;
}

export interface ListTasksResponseDto {
  tasks: TaskResponseDto[];
  flowConversations: FlowConversationResponseDto[];
  toolConversations: ToolConversationResponseDto[];
  automationRuns: string[];
}

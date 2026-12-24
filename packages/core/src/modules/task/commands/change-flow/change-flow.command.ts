import { Command } from "@nestjs/cqrs";
import type { FlowConversationTaskResponseDto } from "@repo/core/modules/task/commands/change-flow/change-flow.response.dto";
import type { CreateTaskSession } from "@repo/core/modules/task/commands/create-task/create-task.command";

export interface ChangeFlowProps {
  id: string;
  flowId: string;
  request: string;
  session: CreateTaskSession;
}

export class ChangeFlowCommand extends Command<FlowConversationTaskResponseDto> {
  public constructor(public readonly props: ChangeFlowProps) {
    super();
  }
}

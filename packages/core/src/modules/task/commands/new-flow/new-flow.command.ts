import { Command } from "@nestjs/cqrs";
import type { NewFlowLevel } from "@repo/core/modules/flow/flow.service";
import type { FlowConversationTaskResponseDto } from "@repo/core/modules/task/commands/change-flow/change-flow.response.dto";
import type { CreateTaskSession } from "@repo/core/modules/task/commands/create-task/create-task.command";

export interface NewFlowProps {
  id: string;
  repoId: string | null;
  level: NewFlowLevel;
  name: string;
  from: string | null;
  request: string;
  session: CreateTaskSession;
}

export class NewFlowCommand extends Command<FlowConversationTaskResponseDto> {
  public constructor(public readonly props: NewFlowProps) {
    super();
  }
}

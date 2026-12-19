import { Command } from "@nestjs/cqrs";
import type { CreateTaskSession } from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";

export interface ChangeFlowProps {
  id: string;
  orgId: string | null;
  flowId: string;
  request: string;
  session: CreateTaskSession;
}

export class ChangeFlowCommand extends Command<CreateTaskResponseDto> {
  public constructor(public readonly props: ChangeFlowProps) {
    super();
  }
}

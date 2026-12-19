import { Command } from "@nestjs/cqrs";
import type { NewFlowLevel } from "@repo/core/modules/flow/flow.service";
import type { CreateTaskSession } from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { NewFlowTaskResponseDto } from "@repo/core/modules/task/commands/new-flow/new-flow.response.dto";

export interface NewFlowProps {
  id: string;
  orgId: string | null;
  repoId: string;
  level: NewFlowLevel;
  name: string;
  from: string | null;
  request: string;
  session: CreateTaskSession;
}

export class NewFlowCommand extends Command<NewFlowTaskResponseDto> {
  public constructor(public readonly props: NewFlowProps) {
    super();
  }
}

import { Command } from "@nestjs/cqrs";
import type { CreateTaskSession } from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";

export interface WriteToolProps {
  id: string;
  repoId: string | null;
  name: string;
  purpose: "new" | "change";
  request: string;
  session: CreateTaskSession;
}

export class WriteToolCommand extends Command<CreateTaskResponseDto> {
  public constructor(public readonly props: WriteToolProps) {
    super();
  }
}

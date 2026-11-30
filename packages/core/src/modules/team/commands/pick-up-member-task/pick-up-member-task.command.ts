import { Command } from "@nestjs/cqrs";
import type { TaskResponseDto } from "@repo/core/modules/task/task.service";

export interface PickUpMemberTaskProps {
  taskId: string;
  repoId: string | null;
}

export class PickUpMemberTaskCommand extends Command<TaskResponseDto> {
  public constructor(public readonly props: PickUpMemberTaskProps) {
    super();
  }
}

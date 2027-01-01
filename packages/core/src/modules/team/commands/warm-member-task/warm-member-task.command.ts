import { Command } from "@nestjs/cqrs";
import type { WarmedTask } from "@repo/core/modules/team/services/member-task-warming/member-task-warming.service";

export interface WarmMemberTaskProps {
  taskId: string;
}

export class WarmMemberTaskCommand extends Command<WarmedTask> {
  public constructor(public readonly props: WarmMemberTaskProps) {
    super();
  }
}

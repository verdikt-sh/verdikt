import { Command } from "@nestjs/cqrs";

export interface PutDownMemberTaskProps {
  taskId: string;
}

export class PutDownMemberTaskCommand extends Command<void> {
  public constructor(public readonly props: PutDownMemberTaskProps) {
    super();
  }
}

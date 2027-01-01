import { Command } from "@nestjs/cqrs";

export interface MoveTaskToPersonalProps {
  taskId: string;
  leavesBehind: boolean;
}

export class MoveTaskToPersonalCommand extends Command<void> {
  public constructor(public readonly props: MoveTaskToPersonalProps) {
    super();
  }
}

import { Command } from "@nestjs/cqrs";

export interface RetryWorktreeProps {
  taskId: string;
}

export class RetryWorktreeCommand extends Command<void> {
  public constructor(public readonly props: RetryWorktreeProps) {
    super();
  }
}

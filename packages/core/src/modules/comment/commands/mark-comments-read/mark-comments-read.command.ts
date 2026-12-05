import { Command } from "@nestjs/cqrs";

export interface MarkCommentsReadProps {
  taskId: string;
  path: string | null;
}

export class MarkCommentsReadCommand extends Command<void> {
  public constructor(public readonly props: MarkCommentsReadProps) {
    super();
  }
}

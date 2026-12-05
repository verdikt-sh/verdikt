import { Command } from "@nestjs/cqrs";

export interface MarkCommentThreadReadProps {
  threadId: string;
  upTo: string;
}

export class MarkCommentThreadReadCommand extends Command<void> {
  public constructor(public readonly props: MarkCommentThreadReadProps) {
    super();
  }
}

import { Command } from "@nestjs/cqrs";

export interface MarkCommentUnreadProps {
  threadId: string;
  commentId: string;
}

export class MarkCommentUnreadCommand extends Command<void> {
  public constructor(public readonly props: MarkCommentUnreadProps) {
    super();
  }
}

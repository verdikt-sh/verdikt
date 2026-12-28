export interface CommentArrival {
  commentId: string;
  threadId: string;
  taskId: string;
  path: string;
  author: string;
  body: string;
  writtenWith: string | null;
  isReply: boolean;
  iWroteInThread: boolean;
  documentMine: boolean;
  memberTask: boolean;
  seq: number;
}

export interface CommentPage {
  reached: number;
  cursor: number;
  arrivals: readonly CommentArrival[];
}

export class CommentsPulledEvent {
  public constructor(
    public readonly orgId: string,
    public readonly page: CommentPage,
  ) {}
}

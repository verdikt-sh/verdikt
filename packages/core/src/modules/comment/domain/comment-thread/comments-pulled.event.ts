export interface CommentArrival {
  commentId: string;
  threadId: string;
  taskId: string;
  path: string;
  author: string;
  body: string;
  isReply: boolean;
  iWroteInThread: boolean;
  documentMine: boolean;
  memberTask: boolean;
  seq: number;
}

export class CommentsPulledEvent {
  public constructor(
    public readonly orgId: string,
    public readonly reached: number,
    public readonly arrivals: readonly CommentArrival[],
  ) {}
}

export interface UnreadCommentThreadResponseDto {
  threadId: string;
  taskId: string;
  path: string;
  unread: number;
  firstUnreadId: string;
}

export interface ListUnreadCommentsResponseDto {
  threads: UnreadCommentThreadResponseDto[];
}

import type { CommentAnchorProps } from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";

type SyncedArgs = {
  id: string;
  visibility: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type CommentThreadSaveArgs = SyncedArgs & {
  taskId: string;
  path: string;
  anchor: CommentAnchorProps;
  resolvedAt: string | null;
  resolvedBy: string | null;
};

export type CommentSaveArgs = SyncedArgs & {
  threadId: string;
  body: string;
  editedAt: string | null;
  writtenWith: string | null;
};

export type CommentArgs = {
  thread: CommentThreadSaveArgs;
  comment: CommentSaveArgs;
};

export type CommentKind = keyof CommentArgs;

export type CommentOutboxEntry<Kind extends CommentKind> = {
  args: CommentArgs[Kind];
  revision: number;
};

export type CommentResolveArgs = {
  id: string;
  resolvedAt: string | null;
  updatedAt: string;
};

export type CommentResolutionEntry = {
  args: CommentResolveArgs;
  revision: number;
};

import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import type { CreateCommentThreadResponseDto } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.response.dto";
import { DeleteCommentCommand } from "@repo/core/modules/comment/commands/delete-comment/delete-comment.command";
import type { DeleteCommentResponseDto } from "@repo/core/modules/comment/commands/delete-comment/delete-comment.response.dto";
import { EditCommentCommand } from "@repo/core/modules/comment/commands/edit-comment/edit-comment.command";
import { MarkCommentThreadReadCommand } from "@repo/core/modules/comment/commands/mark-comment-thread-read/mark-comment-thread-read.command";
import { MarkCommentUnreadCommand } from "@repo/core/modules/comment/commands/mark-comment-unread/mark-comment-unread.command";
import { MarkCommentsReadCommand } from "@repo/core/modules/comment/commands/mark-comments-read/mark-comments-read.command";
import { ReopenCommentThreadCommand } from "@repo/core/modules/comment/commands/reopen-comment-thread/reopen-comment-thread.command";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import { CountOpenCommentThreadsQuery } from "@repo/core/modules/comment/queries/count-open-comment-threads/count-open-comment-threads.query";
import type { CountOpenCommentThreadsResponseDto } from "@repo/core/modules/comment/queries/count-open-comment-threads/count-open-comment-threads.response.dto";
import { GetCommentAuthorQuery } from "@repo/core/modules/comment/queries/get-comment-author/get-comment-author.query";
import type { GetCommentAuthorResponseDto } from "@repo/core/modules/comment/queries/get-comment-author/get-comment-author.response.dto";
import { ListCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.query";
import type { ListCommentThreadsResponseDto } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.response.dto";
import { ListTaskCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-task-comment-threads/list-task-comment-threads.query";
import { ListUnreadCommentsQuery } from "@repo/core/modules/comment/queries/list-unread-comments/list-unread-comments.query";
import type { ListUnreadCommentsResponseDto } from "@repo/core/modules/comment/queries/list-unread-comments/list-unread-comments.response.dto";
import type { CallingActor } from "@repo/host/command/actor";
import type {
  CommentAuthor,
  CommentReadDone,
  CommentThread,
  CommentThreadList,
  CommentThreadRef,
  CountOpenCommentThreadsInput,
  CreateCommentThreadInput,
  DeleteCommentInput,
  DeletedComment,
  EditCommentInput,
  ListCommentThreadsInput,
  ListTaskCommentThreadsInput,
  MarkCommentsReadInput,
  MarkCommentThreadReadInput,
  MarkCommentUnreadInput,
  OpenCommentCounts,
  ReplyToCommentThreadInput,
  UnreadComments,
} from "@repo/sdk";

export function toGetCommentAuthorQuery(): GetCommentAuthorQuery {
  return new GetCommentAuthorQuery();
}

export function toListCommentThreadsQuery(
  input: ListCommentThreadsInput,
): ListCommentThreadsQuery {
  return new ListCommentThreadsQuery({
    taskId: input.taskId,
    path: input.path,
  });
}

export function toListTaskCommentThreadsQuery(
  input: ListTaskCommentThreadsInput,
): ListTaskCommentThreadsQuery {
  return new ListTaskCommentThreadsQuery({ taskIds: input.taskIds });
}

export function toCreateCommentThreadCommand(
  input: CreateCommentThreadInput,
  { writesWith }: CallingActor,
): CreateCommentThreadCommand {
  return new CreateCommentThreadCommand({
    id: input.id,
    taskId: input.taskId,
    path: input.path,
    anchor: {
      unit: input.anchor.unit,
      exact: input.anchor.exact,
      prefix: input.anchor.prefix,
      suffix: input.anchor.suffix,
    },
    comment: { id: input.comment.id, body: input.comment.body },
    writtenWith: writesWith,
  });
}

export function toReplyToCommentThreadCommand(
  input: ReplyToCommentThreadInput,
  { writesWith }: CallingActor,
): ReplyToCommentThreadCommand {
  return new ReplyToCommentThreadCommand({
    threadId: input.threadId,
    id: input.id,
    body: input.body,
    writtenWith: writesWith,
  });
}

export function toEditCommentCommand(
  input: EditCommentInput,
  { writesWith }: CallingActor,
): EditCommentCommand {
  return new EditCommentCommand({
    threadId: input.threadId,
    commentId: input.commentId,
    body: input.body,
    writtenWith: writesWith,
  });
}

export function toDeleteCommentCommand(
  input: DeleteCommentInput,
): DeleteCommentCommand {
  return new DeleteCommentCommand({
    threadId: input.threadId,
    commentId: input.commentId,
  });
}

export function toResolveCommentThreadCommand(
  input: CommentThreadRef,
): ResolveCommentThreadCommand {
  return new ResolveCommentThreadCommand({ threadId: input.threadId });
}

export function toReopenCommentThreadCommand(
  input: CommentThreadRef,
): ReopenCommentThreadCommand {
  return new ReopenCommentThreadCommand({ threadId: input.threadId });
}

export function toCountOpenCommentThreadsQuery(
  input: CountOpenCommentThreadsInput,
): CountOpenCommentThreadsQuery {
  return new CountOpenCommentThreadsQuery({ taskId: input.taskId });
}

export function toCommentAuthor(
  author: GetCommentAuthorResponseDto,
): CommentAuthor {
  return { id: author.id, name: author.name };
}

export function toCommentThreadList(
  list: ListCommentThreadsResponseDto,
): CommentThreadList {
  return { threads: list.threads.map((thread) => toCommentThread(thread)) };
}

export function toCommentThread(
  thread: CreateCommentThreadResponseDto,
): CommentThread {
  return {
    id: thread.id,
    taskId: thread.taskId,
    path: thread.path,
    anchor: {
      unit: thread.anchor.unit,
      exact: thread.anchor.exact,
      prefix: thread.anchor.prefix,
      suffix: thread.anchor.suffix,
    },
    createdAt: thread.createdAt.toISOString(),
    resolvedAt: thread.resolvedAt?.toISOString() ?? null,
    comments: thread.comments.map((comment) => ({
      id: comment.id,
      author: { id: comment.author.id, name: comment.author.name },
      body: comment.body,
      writtenWith: comment.writtenWith,
      createdAt: comment.createdAt.toISOString(),
      editedAt: comment.editedAt?.toISOString() ?? null,
      deleted: comment.deleted,
    })),
  };
}

export function toDeletedComment(
  deleted: DeleteCommentResponseDto,
): DeletedComment {
  return {
    thread: deleted.thread === null ? null : toCommentThread(deleted.thread),
  };
}

export function toOpenCommentCounts(
  counts: CountOpenCommentThreadsResponseDto,
): OpenCommentCounts {
  return {
    counts: counts.counts.map((count) => ({
      path: count.path,
      open: count.open,
    })),
  };
}

export function toListUnreadCommentsQuery(): ListUnreadCommentsQuery {
  return new ListUnreadCommentsQuery();
}

export function toMarkCommentThreadReadCommand(
  input: MarkCommentThreadReadInput,
): MarkCommentThreadReadCommand {
  return new MarkCommentThreadReadCommand({
    threadId: input.threadId,
    upTo: input.upTo,
  });
}

export function toMarkCommentUnreadCommand(
  input: MarkCommentUnreadInput,
): MarkCommentUnreadCommand {
  return new MarkCommentUnreadCommand({
    threadId: input.threadId,
    commentId: input.commentId,
  });
}

export function toMarkCommentsReadCommand(
  input: MarkCommentsReadInput,
): MarkCommentsReadCommand {
  return new MarkCommentsReadCommand({
    taskId: input.taskId,
    path: input.path,
  });
}

export function toUnreadComments(
  unread: ListUnreadCommentsResponseDto,
): UnreadComments {
  return {
    threads: unread.threads.map((thread) => ({
      threadId: thread.threadId,
      taskId: thread.taskId,
      path: thread.path,
      unread: thread.unread,
      firstUnreadId: thread.firstUnreadId,
    })),
  };
}

export function toCommentReadDone(_done: void): CommentReadDone {
  return null;
}

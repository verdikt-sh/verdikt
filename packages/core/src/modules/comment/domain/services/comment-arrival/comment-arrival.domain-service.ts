import { Injectable } from "@nestjs/common";
import type { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import type { CommentEntity } from "@repo/core/modules/comment/domain/comment-thread/comment/comment.entity";
import type { CommentArrival } from "@repo/core/modules/comment/domain/comment-thread/comments-pulled.event";

export interface PulledComment {
  comment: CommentEntity;
  seq: number;
}

export interface ThreadArrivals {
  thread: CommentThreadAggregate;
  stored: CommentThreadAggregate | null;
  pulled: readonly PulledComment[];
  me: string;
  documentMine: boolean;
}

function writtenFirst(one: CommentEntity, other: CommentEntity): number {
  return (
    one.createdAt.getTime() - other.createdAt.getTime() ||
    one.id.localeCompare(other.id)
  );
}

@Injectable()
export class CommentArrivalDomainService {
  public arrivals({
    thread,
    stored,
    pulled,
    me,
    documentMine,
  }: ThreadArrivals): CommentArrival[] {
    if (thread.removed) {
      return [];
    }
    const known = new Set((stored?.comments ?? []).map(({ id }) => id));
    const all = [
      ...(stored?.comments ?? []),
      ...pulled
        .map(({ comment }) => comment)
        .filter(({ id }) => !known.has(id)),
    ].toSorted(writtenFirst);
    const first = all[0]?.id ?? null;
    const iWroteInThread =
      thread.owner === me || all.some(({ owner }) => owner === me);
    return pulled
      .filter(
        ({ comment }) =>
          !known.has(comment.id) && !comment.deleted && comment.owner !== me,
      )
      .map(({ comment, seq }) => ({
        commentId: comment.id,
        threadId: thread.id,
        taskId: thread.taskId,
        path: thread.path,
        author: comment.owner,
        body: comment.body,
        writtenWith: comment.writtenWith,
        isReply: comment.id !== first,
        iWroteInThread,
        documentMine,
        memberTask: !documentMine,
        seq,
      }));
  }
}

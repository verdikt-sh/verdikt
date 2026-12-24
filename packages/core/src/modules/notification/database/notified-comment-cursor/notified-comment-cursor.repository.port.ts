import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { NotifiedCommentCursorAggregate } from "@repo/core/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate";

export const NOTIFIED_COMMENT_CURSOR_REPOSITORY = Symbol(
  "NOTIFIED_COMMENT_CURSOR_REPOSITORY",
);

export interface CommentsOfOrganisation {
  orgId: string;
  commentIds: readonly string[];
}

export interface NotifiedCommentCursorRepositoryPort extends RepositoryPort<NotifiedCommentCursorAggregate> {
  getKnowing(
    comments: CommentsOfOrganisation,
  ): Promise<NotifiedCommentCursorAggregate | null>;
}

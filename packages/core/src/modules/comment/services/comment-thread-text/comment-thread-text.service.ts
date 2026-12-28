import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { ANCHOR } from "@repo/core/modules/comment/mappers/comment-thread.mapper";

export interface CommentThreadText {
  taskId: string;
  path: string;
  passage: string;
  bodies: readonly string[];
}

@Injectable()
export class CommentThreadTextService {
  public constructor(@Inject(COMMENT_DB) private readonly db: CommentDb) {}

  public async textsOf(
    threadIds: readonly string[],
  ): Promise<ReadonlyMap<string, CommentThreadText>> {
    const [mine, theirs, comments] = await Promise.all([
      readList(threadIds, (ids) =>
        this.db
          .selectFrom("comment_thread")
          .select(["id", "task_id", "path", "anchor_json"])
          .where("id", "in", ids)
          .execute(),
      ),
      readList(threadIds, (ids) =>
        this.db
          .selectFrom("member_comment_thread")
          .select(["id", "task_id", "path", "anchor_json"])
          .where("id", "in", ids)
          .execute(),
      ),
      readList(threadIds, (ids) =>
        this.db
          .selectFrom("comment")
          .select(["thread_id", "body"])
          .where("thread_id", "in", ids)
          .where("deleted_at", "is", null)
          .orderBy("created_at")
          .orderBy("id")
          .execute(),
      ),
    ]);
    const written = Map.groupBy(
      comments,
      ({ thread_id: threadId }) => threadId,
    );
    return new Map(
      [...theirs, ...mine].map((row) => [
        row.id,
        {
          taskId: row.task_id,
          path: row.path,
          passage: ANCHOR.parse(row.anchor_json).exact,
          bodies: (written.get(row.id) ?? []).map(({ body }) => body),
        },
      ]),
    );
  }
}

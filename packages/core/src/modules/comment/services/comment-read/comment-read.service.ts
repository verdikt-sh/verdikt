import { Inject, Injectable } from "@nestjs/common";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { TaskService } from "@repo/core/modules/task/task.service";

export interface UnreadCommentThread {
  threadId: string;
  taskId: string;
  path: string;
  unread: number;
  firstUnreadId: string;
}

export interface CommentReadScope {
  taskId: string;
  path: string | null;
}

interface ThreadPlace {
  id: string;
  task_id: string;
  path: string;
}

@Injectable()
export class CommentReadService {
  public constructor(
    @Inject(COMMENT_DB) private readonly db: CommentDb,
    private readonly tasks: TaskService,
  ) {}

  public async unread(): Promise<UnreadCommentThread[]> {
    const rows = await this.db
      .selectFrom("member_comment")
      .innerJoin(
        "comment_outbox_target",
        "comment_outbox_target.org_id",
        "member_comment.org_id",
      )
      .leftJoin(
        "comment_read_mark",
        "comment_read_mark.thread_id",
        "member_comment.thread_id",
      )
      .select((eb) => [
        "member_comment.thread_id",
        eb.fn.countAll<number | string>().as("unread"),
        eb.fn.min("member_comment.id").as("first"),
      ])
      .where("member_comment.deleted_at", "is", null)
      .where((eb) =>
        eb.or([
          eb("comment_read_mark.comment_id", "is", null),
          eb("member_comment.id", ">", eb.ref("comment_read_mark.comment_id")),
        ]),
      )
      .groupBy("member_comment.thread_id")
      .orderBy("member_comment.thread_id")
      .execute();
    if (rows.length === 0) {
      return [];
    }
    const followed = await this.followedThreads(
      rows.map(({ thread_id }) => thread_id),
    );
    return rows.flatMap((row) => {
      const thread = followed.get(row.thread_id) ?? null;
      return thread === null
        ? []
        : [
            {
              threadId: row.thread_id,
              taskId: thread.task_id,
              path: thread.path,
              unread: Number(row.unread),
              firstUnreadId: row.first,
            },
          ];
    });
  }

  public async markRead(threadId: string, upTo: string): Promise<void> {
    await this.db
      .insertInto("comment_read_mark")
      .values({ thread_id: threadId, comment_id: upTo })
      .onConflict((conflict) =>
        conflict
          .column("thread_id")
          .doUpdateSet((update) => ({
            comment_id: update.ref("excluded.comment_id"),
          }))
          .whereRef("comment_read_mark.comment_id", "<", "excluded.comment_id"),
      )
      .execute();
  }

  public async markUnread(threadId: string, commentId: string): Promise<void> {
    const theirs = await this.db
      .selectFrom("member_comment")
      .select("id")
      .where("id", "=", commentId)
      .where("thread_id", "=", threadId)
      .executeTakeFirst()
      .then((row) => row ?? null);
    if (theirs === null) {
      return;
    }
    const before = await this.lastComment(threadId, commentId);
    if (before === null) {
      await this.db
        .deleteFrom("comment_read_mark")
        .where("thread_id", "=", threadId)
        .execute();
      return;
    }
    await this.db
      .insertInto("comment_read_mark")
      .values({ thread_id: threadId, comment_id: before })
      .onConflict((conflict) =>
        conflict.column("thread_id").doUpdateSet({ comment_id: before }),
      )
      .execute();
  }

  public async markAllRead({ taskId, path }: CommentReadScope): Promise<void> {
    const threads = (await this.unread()).filter(
      (thread) =>
        thread.taskId === taskId && (path === null || thread.path === path),
    );
    for (const { threadId } of threads) {
      const last = await this.lastComment(threadId, null);
      if (last !== null) {
        await this.markRead(threadId, last);
      }
    }
  }

  private async lastComment(
    threadId: string,
    before: string | null,
  ): Promise<string | null> {
    const ids = await Promise.all(
      (["comment", "member_comment"] as const).map((table) =>
        this.db
          .selectFrom(table)
          .select((eb) => eb.fn.max<string | null>("id").as("last"))
          .where("thread_id", "=", threadId)
          .$if(before !== null, (query) => query.where("id", "<", before ?? ""))
          .executeTakeFirst(),
      ),
    );
    const found = ids.flatMap((row) => {
      const last = row?.last ?? null;
      return last === null ? [] : [last];
    });
    return found.length === 0 ? null : (found.toSorted().at(-1) ?? null);
  }

  private async followedThreads(
    threadIds: readonly string[],
  ): Promise<ReadonlyMap<string, ThreadPlace>> {
    const [mine, theirs, written, tasks] = await Promise.all([
      this.db
        .selectFrom("comment_thread")
        .select(["id", "task_id", "path"])
        .where("id", "in", threadIds)
        .where("deleted_at", "is", null)
        .where("resolved_at", "is", null)
        .execute(),
      this.db
        .selectFrom("member_comment_thread")
        .innerJoin(
          "comment_outbox_target",
          "comment_outbox_target.org_id",
          "member_comment_thread.org_id",
        )
        .select([
          "member_comment_thread.id",
          "member_comment_thread.task_id",
          "member_comment_thread.path",
        ])
        .where("member_comment_thread.id", "in", threadIds)
        .where("member_comment_thread.resolved_at", "is", null)
        .execute(),
      this.db
        .selectFrom("comment")
        .select("thread_id")
        .distinct()
        .where("thread_id", "in", threadIds)
        .execute(),
      this.tasks.shareable(),
    ]);
    const myTasks = new Set(tasks.map(({ taskId }) => taskId));
    const wroteIn = new Set(written.map(({ thread_id }) => thread_id));
    return new Map(
      [
        ...mine,
        ...theirs.filter(
          (thread) => myTasks.has(thread.task_id) || wroteIn.has(thread.id),
        ),
      ].map((thread) => [thread.id, thread]),
    );
  }
}

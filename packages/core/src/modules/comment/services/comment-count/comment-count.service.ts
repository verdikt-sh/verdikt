import { Inject, Injectable } from "@nestjs/common";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { type Expression, expressionBuilder, type SqlBool, sql } from "kysely";

export type OpenThreadCounts = ReadonlyMap<string, ReadonlyMap<string, number>>;

interface OpenThreadRow {
  task_id: string;
  path: string;
  open: number | string;
}

@Injectable()
export class CommentCountService {
  public constructor(@Inject(COMMENT_DB) private readonly db: CommentDb) {}

  public async openThreadCounts(
    taskIds: readonly string[] | null,
  ): Promise<OpenThreadCounts> {
    if (taskIds?.length === 0) {
      return new Map();
    }
    const counts = new Map<string, Map<string, number>>();
    const rows = [
      ...(await this.myOpenThreads(taskIds)),
      ...(await this.theirOpenThreads(taskIds)),
    ];
    for (const row of rows) {
      const paths = counts.get(row.task_id) ?? new Map<string, number>();
      paths.set(row.path, (paths.get(row.path) ?? 0) + Number(row.open));
      counts.set(row.task_id, paths);
    }
    return counts;
  }

  public async hasMemberComments(taskId: string): Promise<boolean> {
    const theirThread = await this.db
      .selectFrom("member_comment_thread")
      .innerJoin(
        "comment_outbox_target",
        "comment_outbox_target.org_id",
        "member_comment_thread.org_id",
      )
      .select("member_comment_thread.id")
      .where("member_comment_thread.task_id", "=", taskId)
      .where((eb) => eb.not(this.emptied("member_comment_thread.id")))
      .limit(1)
      .executeTakeFirst();
    if (theirThread !== undefined) {
      return true;
    }
    const theirReply = await this.db
      .selectFrom("comment_thread")
      .innerJoin(
        "member_comment",
        "member_comment.thread_id",
        "comment_thread.id",
      )
      .innerJoin(
        "comment_outbox_target",
        "comment_outbox_target.org_id",
        "member_comment.org_id",
      )
      .select("member_comment.id")
      .where("comment_thread.task_id", "=", taskId)
      .where("comment_thread.deleted_at", "is", null)
      .where("member_comment.deleted_at", "is", null)
      .limit(1)
      .executeTakeFirst();
    return theirReply !== undefined;
  }

  public async taskOfThread(threadId: string): Promise<string | null> {
    const mine = await this.db
      .selectFrom("comment_thread")
      .select("task_id")
      .where("id", "=", threadId)
      .executeTakeFirst();
    if (mine !== undefined) {
      return mine.task_id;
    }
    const theirs = await this.db
      .selectFrom("member_comment_thread")
      .select("task_id")
      .where("id", "=", threadId)
      .executeTakeFirst();
    return theirs?.task_id ?? null;
  }

  private emptied(
    threadId: "comment_thread.id" | "member_comment_thread.id",
  ): Expression<SqlBool> {
    const thread = sql.ref<string>(threadId);
    const theirs = this.db
      .selectFrom("member_comment")
      .innerJoin(
        "comment_outbox_target",
        "comment_outbox_target.org_id",
        "member_comment.org_id",
      )
      .select(["member_comment.thread_id", "member_comment.deleted_at"])
      .where("member_comment.thread_id", "=", thread);
    const held = this.db
      .selectFrom("comment")
      .select(["comment.thread_id", "comment.deleted_at"])
      .where("comment.thread_id", "=", thread)
      .unionAll(theirs)
      .as("held");
    return expressionBuilder<never>().exists(
      this.db
        .selectFrom(held)
        .select("held.thread_id")
        .groupBy("held.thread_id")
        .having((eb) =>
          eb(eb.fn.countAll(), "=", eb.fn.count("held.deleted_at")),
        ),
    );
  }

  private myOpenThreads(
    taskIds: readonly string[] | null,
  ): Promise<OpenThreadRow[]> {
    return this.db
      .selectFrom("comment_thread")
      .select((eb) => [
        "task_id",
        "path",
        eb.fn.countAll<number | string>().as("open"),
      ])
      .where("resolved_at", "is", null)
      .where("deleted_at", "is", null)
      .where((eb) => eb.not(this.emptied("comment_thread.id")))
      .$if(taskIds !== null, (query) =>
        query.where("task_id", "in", taskIds ?? []),
      )
      .groupBy(["task_id", "path"])
      .execute();
  }

  private theirOpenThreads(
    taskIds: readonly string[] | null,
  ): Promise<OpenThreadRow[]> {
    return this.db
      .selectFrom("member_comment_thread")
      .innerJoin(
        "comment_outbox_target",
        "comment_outbox_target.org_id",
        "member_comment_thread.org_id",
      )
      .select((eb) => [
        "member_comment_thread.task_id",
        "member_comment_thread.path",
        eb.fn.countAll<number | string>().as("open"),
      ])
      .where("member_comment_thread.resolved_at", "is", null)
      .where((eb) => eb.not(this.emptied("member_comment_thread.id")))
      .$if(taskIds !== null, (query) =>
        query.where("member_comment_thread.task_id", "in", taskIds ?? []),
      )
      .groupBy(["member_comment_thread.task_id", "member_comment_thread.path"])
      .execute();
  }
}

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type {
  CommentThreadRepositoryPort,
  PulledCommentThreads,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import {
  CommentIdTakenException,
  CommentThreadNotFoundException,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import type { CommentThreadTable } from "@repo/db/synced/tables/comment-thread.table";
import { type Selectable, sql } from "kysely";

interface ThreadFilter {
  id: string | null;
  taskId: string | null;
  path: string | null;
}

function byPathThenId(
  left: Selectable<CommentThreadTable>,
  right: Selectable<CommentThreadTable>,
): number {
  return left.path.localeCompare(right.path) || left.id.localeCompare(right.id);
}

@Injectable()
export class CommentThreadRepository implements CommentThreadRepositoryPort {
  readonly #mapper = new CommentThreadMapper();

  public constructor(
    @Inject(COMMENT_DB) private readonly db: CommentDb,
    private readonly events: EventBus,
  ) {}

  public async findAll(): Promise<CommentThreadAggregate[]> {
    const rows = await this.db
      .selectFrom("comment_thread")
      .selectAll()
      .where("deleted_at", "is", null)
      .orderBy("id")
      .execute();
    return this.withComments(rows);
  }

  public async getById(
    id: AggregateID,
  ): Promise<CommentThreadAggregate | null> {
    const mine = await this.myThreads({ id, taskId: null, path: null });
    const rows =
      mine.length > 0
        ? mine
        : await this.theirThreads({ id, taskId: null, path: null });
    const [found] = await this.withComments(rows);
    return found ?? null;
  }

  public async getByIdOrThrow(
    id: AggregateID,
  ): Promise<CommentThreadAggregate> {
    const thread = await this.getById(id);
    if (thread === null) {
      throw new CommentThreadNotFoundException(
        "the comment thread is not here",
      );
    }
    return thread;
  }

  public async findByDocument(
    taskId: string,
    path: string,
  ): Promise<CommentThreadAggregate[]> {
    return this.findThreads({ id: null, taskId, path });
  }

  public async findByTask(taskId: string): Promise<CommentThreadAggregate[]> {
    return this.findThreads({ id: null, taskId, path: null });
  }

  public async save(
    threads: CommentThreadAggregate | readonly CommentThreadAggregate[],
  ): Promise<void> {
    const saved =
      threads instanceof CommentThreadAggregate ? [threads] : threads;
    const stored = saved.map((thread) => ({
      changed: thread.changed,
      ...this.#mapper.toPersistence(thread),
    }));
    const threadRows = stored
      .filter(({ changed, thread }) => changed.has(thread.id))
      .map(({ thread }) => thread);
    const commentRows = stored.flatMap(({ changed, comments }) =>
      comments.filter((comment) => changed.has(comment.id)),
    );
    if (threadRows.length === 0 && commentRows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      const targets = new Set(
        (
          await trx
            .selectFrom("comment_outbox_target")
            .select("org_id")
            .execute()
        ).map(({ org_id }) => org_id),
      );
      const held = await trx
        .selectFrom("member_comment_thread")
        .select("id")
        .where("id", "in", ["", ...threadRows.map(({ id }) => id)])
        .execute();
      const theirIds = new Set(held.map(({ id }) => id));
      const resolutions = threadRows.filter(({ id }) => theirIds.has(id));
      const mine = threadRows.filter(({ id }) => !theirIds.has(id));
      if (mine.length > 0) {
        const written = await trx
          .insertInto("comment_thread")
          .values(mine)
          .onConflict((conflict) =>
            conflict
              .column("id")
              .doUpdateSet((update) => ({
                visibility: update.ref("excluded.visibility"),
                updated_at: update.ref("excluded.updated_at"),
                deleted_at: update.ref("excluded.deleted_at"),
                anchor_json: update.ref("excluded.anchor_json"),
                resolved_at: update.ref("excluded.resolved_at"),
                resolved_by: update.ref("excluded.resolved_by"),
              }))
              .where("comment_thread.deleted_at", "is", null),
          )
          .returning("id")
          .execute();
        if (written.length !== mine.length) {
          throw new CommentIdTakenException(
            "a comment thread id is already used by a deleted thread",
          );
        }
      }
      if (commentRows.length > 0) {
        const written = await trx
          .insertInto("comment")
          .values(commentRows)
          .onConflict((conflict) =>
            conflict
              .column("id")
              .doUpdateSet((update) => ({
                visibility: update.ref("excluded.visibility"),
                updated_at: update.ref("excluded.updated_at"),
                deleted_at: update.ref("excluded.deleted_at"),
                body: update.ref("excluded.body"),
                edited_at: update.ref("excluded.edited_at"),
              }))
              .whereRef("comment.thread_id", "=", "excluded.thread_id"),
          )
          .returning("id")
          .execute();
        if (written.length !== commentRows.length) {
          throw new CommentIdTakenException(
            "a comment id is already used by a comment of another thread",
          );
        }
      }
      for (const row of resolutions) {
        await trx
          .updateTable("member_comment_thread")
          .set({ resolved_at: row.resolved_at, resolved_by: row.resolved_by })
          .where("id", "=", row.id)
          .execute();
      }
      const resolved = resolutions.filter(({ org_id }) => targets.has(org_id));
      if (resolved.length > 0) {
        await trx
          .insertInto("comment_resolution_outbox")
          .values(
            resolved.map((row) => ({
              org_id: row.org_id,
              thread_id: row.id,
              resolved_at: row.resolved_at,
              updated_at: row.updated_at,
              revision: 1,
            })),
          )
          .onConflict((conflict) =>
            conflict.columns(["org_id", "thread_id"]).doUpdateSet((update) => ({
              resolved_at: update.ref("excluded.resolved_at"),
              updated_at: update.ref("excluded.updated_at"),
              revision: sql`comment_resolution_outbox.revision + 1`,
            })),
          )
          .execute();
      }
      const entries = [
        ...mine.map((row) => ({ kind: "thread" as const, row })),
        ...commentRows.map((row) => ({ kind: "comment" as const, row })),
      ].filter(({ row }) => targets.has(row.org_id));
      if (entries.length > 0) {
        await trx
          .insertInto("comment_outbox")
          .values(
            entries.map(({ kind, row }) => ({
              org_id: row.org_id,
              kind,
              row_id: row.id,
              revision: 1,
            })),
          )
          .onConflict((conflict) =>
            conflict.columns(["org_id", "kind", "row_id"]).doUpdateSet({
              revision: sql`comment_outbox.revision + 1`,
            }),
          )
          .execute();
      }
    });
    this.announce(
      stored
        .filter(({ changed }) => changed.size > 0)
        .map(({ thread }) => thread.id),
    );
  }

  public async applyRemote({
    owner,
    threads,
    strays,
    away,
  }: PulledCommentThreads): Promise<void> {
    const stored = threads.map((thread) => this.#mapper.toPersistence(thread));
    const ids = stored.flatMap(({ thread, comments }) => [
      thread.id,
      ...comments.map(({ id }) => id),
    ]);
    if (ids.length === 0 && strays.length === 0 && away.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      const pending = await trx
        .selectFrom("comment_outbox")
        .select("row_id")
        .where("row_id", "in", ["", ...ids])
        .execute();
      const resolving = await trx
        .selectFrom("comment_resolution_outbox")
        .select("thread_id")
        .where("thread_id", "in", ["", ...ids])
        .execute();
      const waiting = new Set([
        ...pending.map(({ row_id }) => row_id),
        ...resolving.map(({ thread_id }) => thread_id),
      ]);
      const { freeThreads, freeComments, theirThreads, theirComments, gone } =
        this.#mapper.splitPulled({ stored, owner, waiting, strays, away });
      if (freeThreads.length > 0) {
        await trx
          .insertInto("comment_thread")
          .values(freeThreads)
          .onConflict((conflict) =>
            conflict
              .column("id")
              .doUpdateSet((update) => ({
                visibility: update.ref("excluded.visibility"),
                updated_at: update.ref("excluded.updated_at"),
                deleted_at: update.ref("excluded.deleted_at"),
                anchor_json: update.ref("excluded.anchor_json"),
                resolved_at: update.ref("excluded.resolved_at"),
                resolved_by: update.ref("excluded.resolved_by"),
              }))
              .whereRef(
                "comment_thread.updated_at",
                "<>",
                "excluded.updated_at",
              ),
          )
          .execute();
      }
      if (freeComments.length > 0) {
        await trx
          .insertInto("comment")
          .values(freeComments)
          .onConflict((conflict) =>
            conflict
              .column("id")
              .doUpdateSet((update) => ({
                visibility: update.ref("excluded.visibility"),
                updated_at: update.ref("excluded.updated_at"),
                deleted_at: update.ref("excluded.deleted_at"),
                body: update.ref("excluded.body"),
                edited_at: update.ref("excluded.edited_at"),
              }))
              .whereRef("comment.thread_id", "=", "excluded.thread_id")
              .whereRef("comment.updated_at", "<>", "excluded.updated_at"),
          )
          .execute();
      }
      if (theirThreads.length > 0) {
        await trx
          .insertInto("member_comment_thread")
          .orReplace()
          .values(theirThreads)
          .execute();
      }
      if (theirComments.length > 0) {
        await trx
          .insertInto("member_comment")
          .orReplace()
          .values(theirComments)
          .execute();
      }
      await trx
        .deleteFrom("member_comment")
        .where("thread_id", "in", gone)
        .execute();
      await trx
        .deleteFrom("member_comment_thread")
        .where("id", "in", gone)
        .execute();
    });
  }

  public async forgetMemberTasks(taskIds: readonly string[]): Promise<void> {
    if (taskIds.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      const threads = await trx
        .selectFrom("member_comment_thread")
        .select("id")
        .where("task_id", "in", taskIds)
        .execute();
      const ids = ["", ...threads.map(({ id }) => id)];
      await trx
        .deleteFrom("member_comment")
        .where("thread_id", "in", ids)
        .execute();
      await trx
        .deleteFrom("member_comment_thread")
        .where("id", "in", ids)
        .execute();
    });
  }

  public async delete(thread: CommentThreadAggregate): Promise<boolean> {
    if (thread.deletedAt === null) {
      throw new ArgumentInvalidException(
        `comment thread ${thread.id} must be deleted before its repository deletes it`,
      );
    }
    const written = {
      deleted_at: thread.deletedAt,
      updated_at: thread.updatedAt,
    };
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("comment_outbox")
        .columns(["org_id", "kind", "row_id", "revision"])
        .expression(
          trx
            .selectFrom("comment_outbox_target")
            .select([
              "org_id",
              sql<"thread">`'thread'`.as("kind"),
              sql<string>`${thread.id}`.as("row_id"),
              sql.lit(1).as("revision"),
            ])
            .where("org_id", "=", thread.orgId)
            .where((where) =>
              where.exists(
                where
                  .selectFrom("comment_thread")
                  .select("id")
                  .where("id", "=", thread.id)
                  .where("deleted_at", "is", null),
              ),
            ),
        )
        .onConflict((conflict) =>
          conflict.columns(["org_id", "kind", "row_id"]).doUpdateSet({
            revision: sql`comment_outbox.revision + 1`,
          }),
        )
        .execute();
      return trx
        .updateTable("comment_thread")
        .set(written)
        .where("id", "=", thread.id)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
    });
    const deleted = result.numUpdatedRows > 0n;
    if (deleted) {
      this.announce([thread.id]);
    }
    return deleted;
  }

  private announce(threadIds: readonly string[]): void {
    this.events.publishAll(
      threadIds.map((threadId) => new CommentThreadSavedEvent(threadId)),
    );
  }

  private async findThreads(
    filter: ThreadFilter,
  ): Promise<CommentThreadAggregate[]> {
    const mine = await this.myThreads(filter);
    const theirs = await this.theirThreads(filter);
    return this.withComments([...mine, ...theirs].toSorted(byPathThenId));
  }

  private myThreads(
    filter: ThreadFilter,
  ): Promise<Selectable<CommentThreadTable>[]> {
    return this.db
      .selectFrom("comment_thread")
      .selectAll()
      .where("deleted_at", "is", null)
      .$if(filter.id !== null, (query) =>
        query.where("id", "=", filter.id ?? ""),
      )
      .$if(filter.taskId !== null, (query) =>
        query.where("task_id", "=", filter.taskId ?? ""),
      )
      .$if(filter.path !== null, (query) =>
        query.where("path", "=", filter.path ?? ""),
      )
      .execute();
  }

  private async theirThreads(
    filter: ThreadFilter,
  ): Promise<Selectable<CommentThreadTable>[]> {
    const rows = await this.db
      .selectFrom("member_comment_thread")
      .innerJoin(
        "comment_outbox_target",
        "comment_outbox_target.org_id",
        "member_comment_thread.org_id",
      )
      .selectAll("member_comment_thread")
      .$if(filter.id !== null, (query) =>
        query.where("member_comment_thread.id", "=", filter.id ?? ""),
      )
      .$if(filter.taskId !== null, (query) =>
        query.where("member_comment_thread.task_id", "=", filter.taskId ?? ""),
      )
      .$if(filter.path !== null, (query) =>
        query.where("member_comment_thread.path", "=", filter.path ?? ""),
      )
      .execute();
    return rows.map((row) => this.#mapper.fromMemberThread(row));
  }

  private async withComments(
    rows: readonly Selectable<CommentThreadTable>[],
  ): Promise<CommentThreadAggregate[]> {
    if (rows.length === 0) {
      return [];
    }
    const threadIds = rows.map((row) => row.id);
    const mine = await this.db
      .selectFrom("comment")
      .selectAll()
      .where("thread_id", "in", threadIds)
      .execute();
    const theirs = await this.db
      .selectFrom("member_comment")
      .innerJoin(
        "comment_outbox_target",
        "comment_outbox_target.org_id",
        "member_comment.org_id",
      )
      .selectAll("member_comment")
      .where("member_comment.thread_id", "in", threadIds)
      .execute();
    const comments = [
      ...mine,
      ...theirs.map((row) => this.#mapper.fromMemberComment(row)),
    ].toSorted((left, right) => left.id.localeCompare(right.id));
    return rows.map((thread) =>
      this.#mapper.toDomain({
        thread,
        comments: comments.filter((comment) => comment.thread_id === thread.id),
      }),
    );
  }
}

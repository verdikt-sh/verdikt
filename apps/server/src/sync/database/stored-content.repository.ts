import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

import { sizeOfTables } from "~/libs/postgres/table-size";
import { textArray } from "~/libs/postgres/text-array";
import type {
  StoredShare,
  StoredSize,
  StoredTask,
} from "~/storage/storage.service";
import type { StoredContentRepositoryPort } from "~/sync/database/stored-content.repository.port";
import { SYNC_DB, type SyncDb } from "~/sync/database/sync.tables";

interface ShareRow {
  owner: string;
  task_id: string;
  bytes: string | null;
  count: string;
}

function toShare({ owner, task_id, bytes, count }: ShareRow): StoredShare {
  return {
    memberId: owner,
    taskId: task_id,
    bytes: Number(bytes),
    count: Number(count),
  };
}

@Injectable()
export class StoredContentRepository implements StoredContentRepositoryPort {
  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public async documents(organizationId: string): Promise<StoredSize> {
    const live = this.db
      .selectFrom("document")
      .where("org_id", "=", organizationId)
      .where("deleted_at", "is", null);
    const [{ bytes }, { count }] = await Promise.all([
      this.db
        .selectFrom(
          live
            .select((eb) => ["content_hash", eb.fn.max("size").as("size")])
            .groupBy("content_hash")
            .as("content"),
        )
        .select((eb) => eb.fn.sum<string | null>("size").as("bytes"))
        .executeTakeFirstOrThrow(),
      live
        .select((eb) => eb.fn.countAll<string>().as("count"))
        .executeTakeFirstOrThrow(),
    ]);
    return { bytes: Number(bytes), count: Number(count) };
  }

  public async comments(organizationId: string): Promise<StoredSize> {
    const [threads, comments] = await Promise.all([
      this.rows("comment_thread", organizationId),
      this.rows("comment", organizationId),
    ]);
    return { bytes: threads.bytes + comments.bytes, count: comments.count };
  }

  public tasks(): Promise<StoredSize> {
    return sizeOfTables(this.db, {
      tables: ["task", "task_activity", "member_task_label", "label_name"],
      counted: "task",
    });
  }

  public automations(): Promise<StoredSize> {
    return sizeOfTables(this.db, {
      tables: ["automation_copy"],
      counted: "automation_copy",
    });
  }

  public async documentShares(organizationId: string): Promise<StoredShare[]> {
    const { rows } = await sql<ShareRow>`
      select
        owner, task_id, count(*) as count,
        sum(size) filter (where place = 1) as bytes
      from (
        select owner, task_id, size, row_number() over (
          partition by content_hash order by updated_at desc, id
        ) as place
        from document
        where org_id = ${organizationId} and deleted_at is null
      ) named
      group by owner, task_id`.execute(this.db);
    return rows.map(toShare);
  }

  public async commentShares(organizationId: string): Promise<StoredShare[]> {
    const { rows } = await sql<ShareRow>`
      select owner, task_id, sum(bytes) as bytes, sum(comments) as count
      from (
        select owner, task_id, 0 as comments,
          pg_column_size(comment_thread.*) as bytes
        from comment_thread
        where org_id = ${organizationId} and deleted_at is null
        union all
        select comment.owner, comment_thread.task_id, 1 as comments,
          pg_column_size(comment.*) as bytes
        from comment
        join comment_thread on comment_thread.id = comment.thread_id
        where comment.org_id = ${organizationId} and comment.deleted_at is null
      ) written
      group by owner, task_id`.execute(this.db);
    return rows.map(toShare);
  }

  public async findTasks(
    organizationId: string,
    ids: readonly string[],
  ): Promise<StoredTask[]> {
    const rows = await this.db
      .selectFrom("task")
      .select(["id", "repo_name", "archived_at"])
      .where("org_id", "=", organizationId)
      .where(sql<boolean>`id = any(${textArray(ids)})`)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      repoName: row.repo_name,
      archivedAt: row.archived_at,
    }));
  }

  private async rows(
    table: "comment" | "comment_thread",
    organizationId: string,
  ): Promise<StoredSize> {
    const { bytes, count } = await this.db
      .selectFrom(table)
      .select((eb) => [
        sql<string | null>`sum(pg_column_size(${sql.table(table)}.*))`.as(
          "bytes",
        ),
        eb.fn.countAll<string>().as("count"),
      ])
      .where("org_id", "=", organizationId)
      .where("deleted_at", "is", null)
      .executeTakeFirstOrThrow();
    return { bytes: Number(bytes), count: Number(count) };
  }
}

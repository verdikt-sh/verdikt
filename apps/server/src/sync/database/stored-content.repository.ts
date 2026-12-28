import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

import type { StoredSize } from "~/storage/storage.service";
import type { StoredContentRepositoryPort } from "~/sync/database/stored-content.repository.port";
import { SYNC_DB, type SyncDb } from "~/sync/database/sync.tables";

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

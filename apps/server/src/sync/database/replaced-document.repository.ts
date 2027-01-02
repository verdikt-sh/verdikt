import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

import { isDeletionHeld } from "~/libs/postgres/prune-grant";
import type { StoredSize } from "~/storage/storage.service";
import {
  isContentNamed,
  isNamedByLiveDocument,
  lockContentToErase,
} from "~/sync/database/content-lock.repository";
import type {
  ReplacedBefore,
  ReplacedContent,
  ReplacedDocumentRepositoryPort,
} from "~/sync/database/replaced-document.repository.port";
import { SYNC_DB, type SyncDb } from "~/sync/database/sync.tables";

@Injectable()
export class ReplacedDocumentRepository implements ReplacedDocumentRepositoryPort {
  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public async listReplaced({
    organizationId,
    before,
  }: ReplacedBefore): Promise<ReplacedContent[]> {
    const rows = await this.db
      .selectFrom("replaced_document")
      .select(["content_hash", "replaced_at"])
      .where("org_id", "=", organizationId)
      .where("replaced_at", "<", before)
      .orderBy("replaced_at")
      .orderBy("content_hash")
      .execute();
    return rows.map((row) => ({
      organizationId,
      hash: row.content_hash,
      replacedAt: row.replaced_at,
    }));
  }

  public forget(
    content: ReplacedContent,
    erase: () => Promise<void>,
  ): Promise<StoredSize | null> {
    const { organizationId, hash, replacedAt } = content;
    return this.db.transaction().execute(async (trx) => {
      if (await isDeletionHeld(trx, organizationId)) {
        return null;
      }
      await lockContentToErase(trx, content);
      const isLive = await isContentNamed(
        trx,
        isNamedByLiveDocument({
          organizationId: sql`${organizationId}`,
          hash: sql`${hash}`,
        }),
      );
      if (isLive) {
        return null;
      }
      const forgotten = await trx
        .deleteFrom("replaced_document")
        .where("org_id", "=", organizationId)
        .where("content_hash", "=", hash)
        .where(
          sql<Date>`date_trunc('milliseconds', replaced_at)`,
          "<=",
          replacedAt,
        )
        .returning("size")
        .executeTakeFirst();
      if (forgotten === undefined) {
        return null;
      }
      await erase();
      return { bytes: forgotten.size, count: 1 };
    });
  }
}

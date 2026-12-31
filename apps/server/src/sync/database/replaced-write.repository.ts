import { sql } from "kysely";

import {
  isContentNamed,
  isNamedByLiveDocument,
} from "~/sync/database/content-lock.repository";
import type { SyncTransaction } from "~/sync/database/sync.tables";

export interface DocumentBefore {
  hash: string;
  size: number;
  owner: string;
  taskId: string;
  isLive: boolean;
}

export interface DocumentChange {
  before: DocumentBefore | null;
  hash: string;
  isLive: boolean;
  isPruned: boolean;
}

export interface DocumentWritten extends DocumentChange {
  organizationId: string;
  at: Date;
}

export function givenUpBy({
  before,
  hash,
  isLive,
  isPruned,
}: DocumentChange): DocumentBefore | null {
  const isNamedStill = before?.hash === hash && (isLive || isPruned);
  return before?.isLive === true && !isNamedStill ? before : null;
}

export async function recordReplaced(
  trx: SyncTransaction,
  written: DocumentWritten,
): Promise<void> {
  const { organizationId, hash, isLive, at } = written;
  if (isLive) {
    await trx
      .deleteFrom("replaced_document")
      .where("org_id", "=", organizationId)
      .where("content_hash", "=", hash)
      .execute();
  }
  const givenUp = givenUpBy(written);
  if (
    givenUp === null ||
    (await isContentNamed(
      trx,
      isNamedByLiveDocument({
        organizationId: sql`${organizationId}`,
        hash: sql`${givenUp.hash}`,
      }),
    ))
  ) {
    return;
  }
  const replaced = {
    size: givenUp.size,
    owner: givenUp.owner,
    task_id: givenUp.taskId,
    replaced_at: at,
  };
  await trx
    .insertInto("replaced_document")
    .values({
      org_id: organizationId,
      content_hash: givenUp.hash,
      ...replaced,
    })
    .onConflict((conflict) =>
      conflict.columns(["org_id", "content_hash"]).doUpdateSet(replaced),
    )
    .execute();
}

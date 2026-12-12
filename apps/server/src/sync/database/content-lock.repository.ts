import { sql } from "kysely";

import type { SyncTransaction } from "~/sync/database/sync.tables";

export interface StoredContent {
  organizationId: string;
  hash: string;
}

function lockKeyOf({ organizationId, hash }: StoredContent) {
  return sql`hashtextextended(${`${organizationId}/${hash}`}, 0)`;
}

export async function lockContentInUse(
  trx: SyncTransaction,
  content: StoredContent,
): Promise<void> {
  await sql`select pg_advisory_xact_lock_shared(${lockKeyOf(content)})`.execute(
    trx,
  );
}

export async function lockContentToErase(
  trx: SyncTransaction,
  content: StoredContent,
): Promise<void> {
  await sql`select pg_advisory_xact_lock(${lockKeyOf(content)})`.execute(trx);
}

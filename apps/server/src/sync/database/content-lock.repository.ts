import { type RawBuilder, sql } from "kysely";

import type { StoredContent } from "~/sync/database/sync-prune.repository.port";
import type { SyncTransaction } from "~/sync/database/sync.tables";

function lockKeyOf({ organizationId, hash }: StoredContent) {
  return sql`hashtextextended(${`${organizationId}/${hash}`}, 0)`;
}

async function lockContentInUse(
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

export interface ContentsWritten {
  organizationId: string;
  inUse: string | null;
  givenUp: string | null;
}

export async function lockContentsWritten(
  trx: SyncTransaction,
  { organizationId, inUse, givenUp }: ContentsWritten,
): Promise<void> {
  const hashes = [inUse, givenUp].filter((hash) => hash !== null).toSorted();
  for (const hash of new Set(hashes)) {
    const lock = hash === givenUp ? lockContentToErase : lockContentInUse;
    await lock(trx, { organizationId, hash });
  }
}

interface NamedContent {
  organizationId: RawBuilder<unknown>;
  hash: RawBuilder<unknown>;
}

export function isNamedByLiveDocument({
  organizationId,
  hash,
}: NamedContent): RawBuilder<boolean> {
  return sql<boolean>`exists (
    select 1 from document as live
    where live.org_id = ${organizationId}
      and live.content_hash = ${hash}
      and live.deleted_at is null
  )`;
}

export function isNamedByReplacedDocument({
  organizationId,
  hash,
}: NamedContent): RawBuilder<boolean> {
  return sql<boolean>`exists (
    select 1 from replaced_document as replaced
    where replaced.org_id = ${organizationId} and replaced.content_hash = ${hash}
  )`;
}

export async function isContentNamed(
  trx: SyncTransaction,
  named: RawBuilder<boolean>,
): Promise<boolean> {
  const { rows } = await sql<{
    named: boolean;
  }>`select ${named} as named`.execute(trx);
  return rows[0]?.named !== false;
}

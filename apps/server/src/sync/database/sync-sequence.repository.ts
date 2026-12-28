import { sql } from "kysely";

import {
  SYNC_CHANNEL,
  type SyncNotification,
  type SyncTransaction,
} from "~/sync/database/sync.tables";

interface SequenceNumbers {
  organizationId: string;
  count: number;
}

export async function takeSequence(
  trx: SyncTransaction,
  { organizationId, count }: SequenceNumbers,
): Promise<number> {
  const counter = await trx
    .insertInto("sync_counter")
    .values({ org_id: organizationId, sync_seq: String(count) })
    .onConflict((conflict) =>
      conflict.column("org_id").doUpdateSet({
        sync_seq: sql<string>`sync_counter.sync_seq + ${count}`,
      }),
    )
    .returning("sync_seq")
    .executeTakeFirstOrThrow();
  return Number(counter.sync_seq);
}

export async function notifyReached(
  trx: SyncTransaction,
  notification: SyncNotification,
): Promise<void> {
  // oxlint-disable-next-line verdikt-persistence/no-raw-json-in-persistence -- the payload of a NOTIFY is read at once by syncNotificationSchema and never stored, so it has no older version to upgrade
  const payload = JSON.stringify(notification);
  await sql`select pg_notify(${SYNC_CHANNEL}, ${payload})`.execute(trx);
}

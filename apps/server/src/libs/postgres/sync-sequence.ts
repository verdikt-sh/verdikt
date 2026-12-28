import { sql, type Transaction } from "kysely";
import { z } from "zod";

export const SYNC_CHANNEL = "verdikt_sync";

export const syncNotificationSchema = z.object({
  organizationId: z.string(),
  seq: z.number().int().min(0),
});

type SyncNotification = z.infer<typeof syncNotificationSchema>;

interface SequenceNumbers {
  organizationId: string;
  count: number;
}

export async function takeSequence<Tables>(
  trx: Transaction<Tables>,
  { organizationId, count }: SequenceNumbers,
): Promise<number> {
  const { rows } = await sql<{ sync_seq: string }>`
    insert into sync_counter (org_id, sync_seq)
    values (${organizationId}, ${String(count)})
    on conflict (org_id) do update
    set sync_seq = sync_counter.sync_seq + excluded.sync_seq
    returning sync_seq`.execute(trx);
  return Number(rows[0]?.sync_seq);
}

export async function reachedSequence<Tables>(
  trx: Transaction<Tables>,
  organizationId: string,
): Promise<number> {
  const { rows } = await sql<{ sync_seq: string }>`
    select sync_seq from sync_counter
    where org_id = ${organizationId}`.execute(trx);
  return Number(rows[0]?.sync_seq ?? 0);
}

export async function notifyReached<Tables>(
  trx: Transaction<Tables>,
  notification: SyncNotification,
): Promise<void> {
  const payload = JSON.stringify(notification);
  await sql`select pg_notify(${SYNC_CHANNEL}, ${payload})`.execute(trx);
}

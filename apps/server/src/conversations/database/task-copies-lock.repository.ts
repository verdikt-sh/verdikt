import { sql } from "kysely";

import type { ConversationsTransaction } from "~/conversations/database/conversations.tables";

export interface TaskCopies {
  organizationId: string;
  owner: string;
  taskId: string;
}

function lockKeyOf({ organizationId, owner, taskId }: TaskCopies) {
  return sql`hashtextextended(${`conversations/${organizationId}/${owner}/${taskId}`}, 0)`;
}

export async function lockCopiesToOpen(
  trx: ConversationsTransaction,
  copies: TaskCopies,
): Promise<void> {
  await sql`select pg_advisory_xact_lock_shared(${lockKeyOf(copies)})`.execute(
    trx,
  );
}

export async function lockCopiesToDelete(
  trx: ConversationsTransaction,
  copies: TaskCopies,
): Promise<void> {
  await sql`select pg_advisory_xact_lock(${lockKeyOf(copies)})`.execute(trx);
}

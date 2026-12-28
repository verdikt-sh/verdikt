import { sql } from "kysely";

import type { TaskCopies } from "~/conversations/database/conversation-pruning.repository.port";
import type { ConversationsTransaction } from "~/conversations/database/conversations.tables";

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

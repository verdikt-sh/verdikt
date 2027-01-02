import { sql, type SqlBool } from "kysely";

import type { ConversationsTransaction } from "~/conversations/database/conversations.tables";
import { textArray } from "~/libs/postgres/text-array";

export async function emptyToDelete(
  trx: ConversationsTransaction,
  { ids, at }: { ids: readonly string[]; at: Date },
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  await trx
    .deleteFrom("conversation_chunk")
    .where(sql<SqlBool>`copy_id = any(${textArray(ids)})`)
    .execute();
  await trx
    .updateTable("conversation_copy")
    .set((eb) => ({
      pruned_chunks: eb.ref("chunks"),
      stored_bytes: 0,
      deletion_asked_at: at,
    }))
    .where(sql<SqlBool>`id = any(${textArray(ids)})`)
    .execute();
}

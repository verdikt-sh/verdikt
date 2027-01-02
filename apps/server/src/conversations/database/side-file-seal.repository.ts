import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { z } from "zod";

import type { SealedSideFile } from "~/conversations/database/conversation-copy.repository.port";
import type { ConversationsTransaction } from "~/conversations/database/conversations.tables";
import { emptyToDelete } from "~/conversations/database/emptied-copies.repository";

const REPLACED_REMEMBERED = 50;

const REPLACED_IDS = versionedJson(z.array(z.string()));

export function replacedIdsOf(stored: string | null): string[] {
  return stored === null ? [] : REPLACED_IDS.parse(stored);
}

export async function sealSideFile(
  trx: ConversationsTransaction,
  { fileId, side, chunks, hash, at }: SealedSideFile,
): Promise<string[] | null> {
  const sealed = await trx
    .updateTable("conversation_copy")
    .set({ whole_hash: hash })
    .where("id", "=", fileId)
    .where("side_of", "=", side.copyId)
    .where("side_path", "=", side.path)
    .where("chunks", "=", chunks)
    .where("deletion_asked_at", "is", null)
    .returning(["id", "replaced_ids_json"])
    .executeTakeFirst();
  if (sealed === undefined) {
    return null;
  }
  const replaced = await trx
    .selectFrom("conversation_copy")
    .select(["id", "replaced_ids_json"])
    .where("side_of", "=", side.copyId)
    .where("side_path", "=", side.path)
    .where("id", "!=", fileId)
    .where("deletion_asked_at", "is", null)
    .orderBy("id")
    .forUpdate()
    .execute();
  const ids = replaced.map(({ id }) => id);
  if (ids.length > 0) {
    const known = [sealed, ...replaced].flatMap(({ replaced_ids_json }) =>
      replacedIdsOf(replaced_ids_json),
    );
    const remembered = [...ids, ...known].slice(0, REPLACED_REMEMBERED);
    await trx
      .updateTable("conversation_copy")
      .set({ replaced_ids_json: REPLACED_IDS.stringify(remembered) })
      .where("id", "=", fileId)
      .execute();
    await emptyToDelete(trx, { ids, at });
  }
  return ids;
}

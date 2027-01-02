import type {
  ServerTables,
  SyncJournalTables,
  SyncSeqTables,
} from "@repo/db/postgres/postgres.database";
import type { Kysely, Transaction } from "kysely";

export const SYNC_DB = Symbol("SYNC_DB");

export type SyncTables = SyncSeqTables &
  SyncJournalTables &
  Pick<ServerTables, "member_task_label" | "label_name" | "replaced_document">;

export type SyncDb = Kysely<SyncTables>;

export type SyncTransaction = Transaction<SyncTables>;

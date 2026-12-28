import type {
  SyncJournalTables,
  SyncSeqTables,
} from "@repo/db/postgres/postgres.database";
import type { Kysely, Transaction } from "kysely";
import { z } from "zod";

export const SYNC_DB = Symbol("SYNC_DB");

export const SYNC_CHANNEL = "verdikt_sync";

export const syncNotificationSchema = z.object({
  organizationId: z.string(),
  seq: z.number().int().min(0),
});

export type SyncNotification = z.infer<typeof syncNotificationSchema>;

export function syncNotificationText(notification: SyncNotification): string {
  return JSON.stringify(notification);
}

export type SyncTables = SyncSeqTables & SyncJournalTables;

export type SyncDb = Kysely<SyncTables>;

export type SyncTransaction = Transaction<SyncTables>;

import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const SYNC_DB = Symbol("SYNC_DB");

export type SyncDb = Kysely<
  ModuleTables<
    | "sync_organisation"
    | "sync_withdrawal"
    | "returned_task"
    | "sync_unsent_write"
  >
>;

import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const DEVICE_STORAGE_DB = Symbol("DEVICE_STORAGE_DB");

export const DATABASE_ROOM = Symbol("DATABASE_ROOM");

export type DeviceStorageDb = Kysely<
  ModuleTables<
    | "send_rules"
    | "sending_state"
    | "storage_measure"
    | "storage_pending_removal"
  >
>;

import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const STORAGE_DB = Symbol("STORAGE_DB");

export type StorageTables = ModuleTables<
  | "storage_policy"
  | "storage_snapshot"
  | "storage_alert"
  | "storage_limit"
  | "storage_hold"
>;

export type StorageDb = Kysely<StorageTables>;

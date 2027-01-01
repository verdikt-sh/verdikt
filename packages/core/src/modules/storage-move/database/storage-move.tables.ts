import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const STORAGE_MOVE_DB = Symbol("STORAGE_MOVE_DB");

export const STORAGE_MOVE_DURABLE_WRITES = Symbol(
  "STORAGE_MOVE_DURABLE_WRITES",
);

export type StorageMoveDb = Kysely<
  ModuleTables<"storage_move" | "storage_move_proof">
>;

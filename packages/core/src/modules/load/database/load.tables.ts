import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const LOAD_DB = Symbol("LOAD_DB");

export type LoadDb = Kysely<
  ModuleTables<"load_minute" | "load_hour" | "load_annotation" | "load_upload">
>;

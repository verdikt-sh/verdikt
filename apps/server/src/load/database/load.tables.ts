import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const LOAD_DB = Symbol("LOAD_DB");

export type LoadTables = ModuleTables<"member_load_hour" | "load_sharing">;

export type LoadDb = Kysely<LoadTables>;

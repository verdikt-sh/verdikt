import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const SCRIPT_DB = Symbol("SCRIPT_DB");

export type ScriptDb = Kysely<ModuleTables<"script_run" | "step_script_run">>;

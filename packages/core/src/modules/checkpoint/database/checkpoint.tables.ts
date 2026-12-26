import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const CHECKPOINT_DB = Symbol("CHECKPOINT_DB");

export type CheckpointDb = Kysely<ModuleTables<"code_switch" | "run_branch">>;

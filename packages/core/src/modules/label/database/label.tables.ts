import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const LABEL_DB = Symbol("LABEL_DB");

export type LabelDb = Kysely<ModuleTables<"task_label">>;

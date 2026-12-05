import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const TASK_PANEL_DB = Symbol("TASK_PANEL_DB");

export type TaskPanelDb = Kysely<ModuleTables<"task_panel">>;

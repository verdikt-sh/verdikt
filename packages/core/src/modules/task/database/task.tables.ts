import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const TASK_DB = Symbol("TASK_DB");

export type TaskDb = Kysely<
  ModuleTables<"task" | "task_outbox" | "task_outbox_target" | "picked_up_task">
>;

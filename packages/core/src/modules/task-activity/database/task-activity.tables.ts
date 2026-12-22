import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const TASK_ACTIVITY_DB = Symbol("TASK_ACTIVITY_DB");

export type TaskActivityDb = Kysely<
  ModuleTables<
    | "task_activity"
    | "task_activity_outbox"
    | "task_activity_outbox_target"
    | "member_task_activity"
  >
>;

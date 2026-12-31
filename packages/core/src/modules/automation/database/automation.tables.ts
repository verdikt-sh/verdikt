import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const AUTOMATION_DB = Symbol("AUTOMATION_DB");

export type AutomationDb = Kysely<
  ModuleTables<
    | "automation"
    | "automation_occurrence"
    | "automation_outbox"
    | "automation_outbox_target"
    | "trigger_event"
    | "trigger_reading"
  >
>;

import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const TEAM_DB = Symbol("TEAM_DB");

export type TeamDb = Kysely<
  ModuleTables<
    | "member_task"
    | "member_document"
    | "member_task_outside"
    | "member_document_copy"
    | "member_document_released"
    | "shared_task_name"
  >
>;

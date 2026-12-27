import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const LABEL_DB = Symbol("LABEL_DB");

export type LabelDb = Kysely<
  ModuleTables<
    | "task_label"
    | "task_label_outbox"
    | "known_label_name"
    | "known_label_name_outbox"
    | "label_outbox_target"
    | "task_label_found"
  >
>;

export type LabelTables = LabelDb extends Kysely<infer Tables> ? Tables : never;

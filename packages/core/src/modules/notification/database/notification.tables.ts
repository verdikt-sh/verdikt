import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const NOTIFICATION_DB = Symbol("NOTIFICATION_DB");

export type NotificationDb = Kysely<
  ModuleTables<
    | "notified_comment"
    | "notified_comment_cursor"
    | "notified_storage_alert"
    | "notifier_tool"
  >
>;

import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const COMMENT_DB = Symbol("COMMENT_DB");

export type CommentDb = Kysely<
  ModuleTables<
    | "comment_thread"
    | "comment"
    | "comment_outbox"
    | "comment_outbox_target"
    | "member_comment_thread"
    | "member_comment"
    | "comment_resolution_outbox"
    | "comment_read_mark"
  >
>;

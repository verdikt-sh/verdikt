import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const CONVERSATION_UPLOAD_DB = Symbol("CONVERSATION_UPLOAD_DB");

export type ConversationUploadDb = Kysely<
  ModuleTables<
    | "conversation_masked_places"
    | "conversation_side_upload"
    | "conversation_upload"
  >
>;

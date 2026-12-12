import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const DOCUMENTS_DB = Symbol("DOCUMENTS_DB");

export type DocumentsTables = ModuleTables<"document" | "server_setting">;

export type DocumentsDb = Kysely<DocumentsTables>;

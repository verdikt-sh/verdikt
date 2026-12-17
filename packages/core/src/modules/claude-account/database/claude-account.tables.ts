import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const CLAUDE_ACCOUNT_DB = Symbol("CLAUDE_ACCOUNT_DB");

export type ClaudeAccountDb = Kysely<ModuleTables<"claude_account">>;

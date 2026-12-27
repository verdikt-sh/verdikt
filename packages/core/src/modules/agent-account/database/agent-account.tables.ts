import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const AGENT_ACCOUNT_DB = Symbol("AGENT_ACCOUNT_DB");

export type AgentAccountDb = Kysely<
  ModuleTables<"agent_account" | "space_account" | "session_account_choice">
>;

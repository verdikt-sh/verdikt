import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const COST_DB = Symbol("COST_DB");

export type CostTables = ModuleTables<
  | "cost_place"
  | "cost_entry"
  | "cost_slot"
  | "cost_cursor"
  | "cost_space"
  | "cost_gap"
  | "cost_left_conversation"
  | "cost_conversation_file"
  | "cost_exchange"
  | "cost_slot_outbox"
  | "cost_forget_outbox"
  | "cost_session"
  | "cost_session_sent"
>;

export type CostDb = Kysely<CostTables>;

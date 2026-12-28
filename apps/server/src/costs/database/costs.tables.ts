import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely, Transaction } from "kysely";

export const COSTS_DB = Symbol("COSTS_DB");

export type CostsTables = ModuleTables<
  "member_cost_slot" | "member_cost_session" | "member_cost_forgotten"
>;

export type CostsDb = Kysely<CostsTables>;

export type CostsTransaction = Transaction<CostsTables>;

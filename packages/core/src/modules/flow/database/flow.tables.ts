import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const FLOW_DB = Symbol("FLOW_DB");

type FlowTables = ModuleTables<
  | "flow_run"
  | "flow_run_step"
  | "flow_step_attempt"
  | "new_flow"
  | "flow_conversation"
>;

export type FlowDb = Kysely<FlowTables>;

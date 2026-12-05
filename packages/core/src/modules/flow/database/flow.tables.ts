import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const FLOW_DB = Symbol("FLOW_DB");

export type FlowDb = Kysely<ModuleTables<"flow_run">>;

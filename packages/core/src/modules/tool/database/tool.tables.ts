import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const TOOL_DB = Symbol("TOOL_DB");

export type ToolDb = Kysely<ModuleTables<"tool_call" | "left_out_tool">>;

import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const TOOL_DB = Symbol("TOOL_DB");

export type ToolTables = ModuleTables<"tool_call" | "left_out_tool">;

export type ToolDb = Kysely<ToolTables>;

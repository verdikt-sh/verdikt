import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const WORKTREE_DB = Symbol("WORKTREE_DB");

export type WorktreeDb = Kysely<ModuleTables<"worktree" | "lane_worktree">>;

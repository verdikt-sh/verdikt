import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const SKILL_USE_DB = Symbol("SKILL_USE_DB");

export type SkillUseDb = Kysely<ModuleTables<"skill_use_upload">>;

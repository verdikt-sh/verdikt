import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const SKILL_USES_DB = Symbol("SKILL_USES_DB");

export type SkillUsesTables = ModuleTables<"skill_use">;

export type SkillUsesDb = Kysely<SkillUsesTables>;

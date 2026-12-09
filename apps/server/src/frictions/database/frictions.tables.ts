import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const FRICTIONS_DB = Symbol("FRICTIONS_DB");

export type FrictionsTables = ModuleTables<"friction">;

export type FrictionsDb = Kysely<FrictionsTables>;

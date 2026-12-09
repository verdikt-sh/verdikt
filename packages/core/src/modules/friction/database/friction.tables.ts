import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely } from "kysely";

export const FRICTION_DB = Symbol("FRICTION_DB");

export type FrictionDb = Kysely<ModuleTables<"friction_upload">>;

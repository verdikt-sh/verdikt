import type { ModuleTables } from "@repo/core/modules/database/database.module";
import type { Kysely, Transaction } from "kysely";

export const SENDING_DB = Symbol("SENDING_DB");

export type SendingTables = ModuleTables<"send_rule" | "send_report">;

export type SendingDb = Kysely<SendingTables>;

export type SendingTransaction = Transaction<SendingTables>;

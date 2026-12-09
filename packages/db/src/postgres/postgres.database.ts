import {
  AUTH_ACCOUNT_COLUMNS,
  type AuthAccountTable,
} from "@repo/db/postgres/tables/auth-account.table";
import {
  AUTH_SESSION_COLUMNS,
  type AuthSessionTable,
} from "@repo/db/postgres/tables/auth-session.table";
import {
  AUTH_USER_COLUMNS,
  type AuthUserTable,
} from "@repo/db/postgres/tables/auth-user.table";
import {
  AUTH_VERIFICATION_COLUMNS,
  type AuthVerificationTable,
} from "@repo/db/postgres/tables/auth-verification.table";
import {
  CONVERSATION_CHUNK_COLUMNS,
  type ConversationChunkTable,
} from "@repo/db/postgres/tables/conversation-chunk.table";
import {
  CONVERSATION_COPY_COLUMNS,
  type ConversationCopyTable,
} from "@repo/db/postgres/tables/conversation-copy.table";
import {
  FRICTION_COLUMNS,
  type FrictionTable,
} from "@repo/db/postgres/tables/friction.table";
import {
  LINK_COLUMNS,
  type LinkTable,
} from "@repo/db/postgres/tables/link.table";
import {
  MEMBER_LOAD_HOUR_COLUMNS,
  type MemberLoadHourTable,
} from "@repo/db/postgres/tables/member-load-hour.table";
import {
  SERVER_SETTING_COLUMNS,
  type ServerSettingTable,
} from "@repo/db/postgres/tables/server-setting.table";
import {
  SKILL_USE_COLUMNS,
  type SkillUseTable,
} from "@repo/db/postgres/tables/skill-use.table";
import {
  SYNC_CLIENT_COLUMNS,
  type SyncClientTable,
} from "@repo/db/postgres/tables/sync-client.table";
import {
  SYNC_COUNTER_COLUMNS,
  type SyncCounterTable,
} from "@repo/db/postgres/tables/sync-counter.table";
import {
  SYNC_REFUSED_MUTATION_COLUMNS,
  type SyncRefusedMutationTable,
} from "@repo/db/postgres/tables/sync-refused-mutation.table";
import {
  SYNCED_COLUMNS,
  type SyncedDatabase,
} from "@repo/db/synced/synced.database";
import type { DatabaseColumns } from "@repo/db/table-columns/table-columns";

export interface SyncJournalTables {
  sync_counter: SyncCounterTable;
  sync_client: SyncClientTable;
  sync_refused_mutation: SyncRefusedMutationTable;
}

export interface SyncSeqColumn {
  sync_seq: string;
}

export type SyncSeqTables = {
  [Table in keyof SyncedDatabase]: SyncedDatabase[Table] & SyncSeqColumn;
};

export interface ServerTables {
  auth_user: AuthUserTable;
  auth_session: AuthSessionTable;
  auth_account: AuthAccountTable;
  auth_verification: AuthVerificationTable;
  link: LinkTable;
  server_setting: ServerSettingTable;
  conversation_copy: ConversationCopyTable;
  conversation_chunk: ConversationChunkTable;
  member_load_hour: MemberLoadHourTable;
  skill_use: SkillUseTable;
  friction: FrictionTable;
}

export type PostgresDatabase = SyncedDatabase &
  SyncJournalTables &
  ServerTables;

export const POSTGRES_COLUMNS = {
  ...SYNCED_COLUMNS,
  sync_counter: SYNC_COUNTER_COLUMNS,
  sync_client: SYNC_CLIENT_COLUMNS,
  sync_refused_mutation: SYNC_REFUSED_MUTATION_COLUMNS,
  auth_user: AUTH_USER_COLUMNS,
  auth_session: AUTH_SESSION_COLUMNS,
  auth_account: AUTH_ACCOUNT_COLUMNS,
  auth_verification: AUTH_VERIFICATION_COLUMNS,
  link: LINK_COLUMNS,
  server_setting: SERVER_SETTING_COLUMNS,
  conversation_copy: CONVERSATION_COPY_COLUMNS,
  conversation_chunk: CONVERSATION_CHUNK_COLUMNS,
  member_load_hour: MEMBER_LOAD_HOUR_COLUMNS,
  skill_use: SKILL_USE_COLUMNS,
  friction: FRICTION_COLUMNS,
} as const satisfies DatabaseColumns<PostgresDatabase>;

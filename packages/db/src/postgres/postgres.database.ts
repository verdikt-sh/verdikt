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
  COST_FORGOTTEN_COLUMNS,
  type CostForgottenTable,
} from "@repo/db/postgres/tables/cost-forgotten.table";
import {
  COST_SESSION_COLUMNS,
  type CostSessionTable,
} from "@repo/db/postgres/tables/cost-session.table";
import {
  COST_SLOT_COLUMNS,
  type CostSlotTable,
} from "@repo/db/postgres/tables/cost-slot.table";
import {
  FLOW_STEP_START_COLUMNS,
  type FlowStepStartTable,
} from "@repo/db/postgres/tables/flow-step-start.table";
import {
  FRICTION_COLUMNS,
  type FrictionTable,
} from "@repo/db/postgres/tables/friction.table";
import {
  LABEL_NAME_COLUMNS,
  type LabelNameTable,
} from "@repo/db/postgres/tables/label-name.table";
import {
  LINK_COLUMNS,
  type LinkTable,
} from "@repo/db/postgres/tables/link.table";
import {
  LOAD_SHARING_COLUMNS,
  type LoadSharingTable,
} from "@repo/db/postgres/tables/load-sharing.table";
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
  STORAGE_ALERT_COLUMNS,
  type StorageAlertTable,
} from "@repo/db/postgres/tables/storage-alert.table";
import {
  STORAGE_POLICY_COLUMNS,
  type StoragePolicyTable,
} from "@repo/db/postgres/tables/storage-policy.table";
import {
  STORAGE_SNAPSHOT_COLUMNS,
  type StorageSnapshotTable,
} from "@repo/db/postgres/tables/storage-snapshot.table";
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
  TASK_LABEL_COLUMNS,
  type TaskLabelTable,
} from "@repo/db/postgres/tables/task-label.table";
import {
  SYNCED_COLUMNS,
  type SyncedDatabase,
} from "@repo/db/synced/synced.database";
import type { DatabaseColumns } from "@repo/db/table-columns/table-columns";
import type { ColumnType } from "kysely";

export interface SyncJournalTables {
  sync_counter: SyncCounterTable;
  sync_client: SyncClientTable;
  sync_refused_mutation: SyncRefusedMutationTable;
}

export interface SyncSeqColumn {
  sync_seq: string;
}

export interface PrunedThroughColumn {
  pruned_through: ColumnType<Date | null, Date | null | undefined, Date | null>;
}

export type PrunableTableName = "document" | "comment_thread" | "comment";

export type SyncSeqTables = {
  [Table in keyof SyncedDatabase]: SyncedDatabase[Table] &
    SyncSeqColumn &
    (Table extends PrunableTableName ? PrunedThroughColumn : unknown);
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
  load_sharing: LoadSharingTable;
  skill_use: SkillUseTable;
  flow_step_start: FlowStepStartTable;
  friction: FrictionTable;
  storage_alert: StorageAlertTable;
  storage_policy: StoragePolicyTable;
  storage_snapshot: StorageSnapshotTable;
  task_label: TaskLabelTable;
  label_name: LabelNameTable;
  cost_slot: CostSlotTable;
  cost_session: CostSessionTable;
  cost_forgotten: CostForgottenTable;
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
  load_sharing: LOAD_SHARING_COLUMNS,
  skill_use: SKILL_USE_COLUMNS,
  flow_step_start: FLOW_STEP_START_COLUMNS,
  friction: FRICTION_COLUMNS,
  storage_alert: STORAGE_ALERT_COLUMNS,
  storage_policy: STORAGE_POLICY_COLUMNS,
  storage_snapshot: STORAGE_SNAPSHOT_COLUMNS,
  task_label: TASK_LABEL_COLUMNS,
  label_name: LABEL_NAME_COLUMNS,
  cost_slot: COST_SLOT_COLUMNS,
  cost_session: COST_SESSION_COLUMNS,
  cost_forgotten: COST_FORGOTTEN_COLUMNS,
} as const satisfies DatabaseColumns<PostgresDatabase>;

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
  AUTOMATION_COPY_COLUMNS,
  type AutomationCopyTable,
} from "@repo/db/postgres/tables/automation-copy.table";
import {
  CONVERSATION_CHUNK_COLUMNS,
  type ConversationChunkTable,
} from "@repo/db/postgres/tables/conversation-chunk.table";
import {
  CONVERSATION_COPY_COLUMNS,
  type ConversationCopyTable,
} from "@repo/db/postgres/tables/conversation-copy.table";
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
  MEMBER_COST_FORGOTTEN_COLUMNS,
  type MemberCostForgottenTable,
} from "@repo/db/postgres/tables/member-cost-forgotten.table";
import {
  MEMBER_COST_SESSION_COLUMNS,
  type MemberCostSessionTable,
} from "@repo/db/postgres/tables/member-cost-session.table";
import {
  MEMBER_COST_SLOT_COLUMNS,
  type MemberCostSlotTable,
} from "@repo/db/postgres/tables/member-cost-slot.table";
import {
  MEMBER_LOAD_HOUR_COLUMNS,
  type MemberLoadHourTable,
} from "@repo/db/postgres/tables/member-load-hour.table";
import {
  MEMBER_TASK_LABEL_COLUMNS,
  type MemberTaskLabelTable,
} from "@repo/db/postgres/tables/member-task-label.table";
import {
  REPLACED_DOCUMENT_COLUMNS,
  type ReplacedDocumentTable,
} from "@repo/db/postgres/tables/replaced-document.table";
import {
  SEND_REPORT_COLUMNS,
  type SendReportTable,
} from "@repo/db/postgres/tables/send-report.table";
import {
  SEND_RULE_COLUMNS,
  type SendRuleTable,
} from "@repo/db/postgres/tables/send-rule.table";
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
  STORAGE_HOLD_COLUMNS,
  type StorageHoldTable,
} from "@repo/db/postgres/tables/storage-hold.table";
import {
  STORAGE_LIMIT_COLUMNS,
  type StorageLimitTable,
} from "@repo/db/postgres/tables/storage-limit.table";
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
  SYNC_EPOCH_COLUMNS,
  type SyncEpochTable,
} from "@repo/db/postgres/tables/sync-epoch.table";
import {
  SYNC_REFUSED_MUTATION_COLUMNS,
  type SyncRefusedMutationTable,
} from "@repo/db/postgres/tables/sync-refused-mutation.table";
import {
  SYNCED_COLUMNS,
  type SyncedDatabase,
} from "@repo/db/synced/synced.database";
import type { DatabaseColumns } from "@repo/db/table-columns/table-columns";
import type { ColumnType } from "kysely";

export interface SyncJournalTables {
  sync_counter: SyncCounterTable;
  sync_client: SyncClientTable;
  sync_epoch: SyncEpochTable;
  sync_refused_mutation: SyncRefusedMutationTable;
}

export interface SyncSeqColumn {
  sync_seq: string;
}

export interface PrunedThroughColumn {
  pruned_through: ColumnType<Date | null, Date | null | undefined, Date | null>;
}

export interface ArchiveSeenColumn {
  archive_seen_at: ColumnType<
    Date | null,
    Date | null | undefined,
    Date | null
  >;
}

export type PrunableTableName = "document" | "comment_thread" | "comment";

export interface OwnerTables {
  automation_copy: AutomationCopyTable;
}

type NumberedTables = SyncedDatabase & OwnerTables;

export type SyncSeqTables = {
  [Table in keyof NumberedTables]: NumberedTables[Table] &
    SyncSeqColumn &
    (Table extends PrunableTableName ? PrunedThroughColumn : unknown) &
    (Table extends "task" ? ArchiveSeenColumn : unknown);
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
  storage_limit: StorageLimitTable;
  storage_hold: StorageHoldTable;
  send_rule: SendRuleTable;
  send_report: SendReportTable;
  replaced_document: ReplacedDocumentTable;
  member_task_label: MemberTaskLabelTable;
  label_name: LabelNameTable;
  member_cost_slot: MemberCostSlotTable;
  member_cost_session: MemberCostSessionTable;
  member_cost_forgotten: MemberCostForgottenTable;
}

export type PostgresDatabase = SyncedDatabase &
  OwnerTables &
  SyncJournalTables &
  ServerTables;

export const POSTGRES_COLUMNS = {
  ...SYNCED_COLUMNS,
  automation_copy: AUTOMATION_COPY_COLUMNS,
  sync_counter: SYNC_COUNTER_COLUMNS,
  sync_client: SYNC_CLIENT_COLUMNS,
  sync_epoch: SYNC_EPOCH_COLUMNS,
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
  storage_limit: STORAGE_LIMIT_COLUMNS,
  storage_hold: STORAGE_HOLD_COLUMNS,
  send_rule: SEND_RULE_COLUMNS,
  send_report: SEND_REPORT_COLUMNS,
  replaced_document: REPLACED_DOCUMENT_COLUMNS,
  member_task_label: MEMBER_TASK_LABEL_COLUMNS,
  label_name: LABEL_NAME_COLUMNS,
  member_cost_slot: MEMBER_COST_SLOT_COLUMNS,
  member_cost_session: MEMBER_COST_SESSION_COLUMNS,
  member_cost_forgotten: MEMBER_COST_FORGOTTEN_COLUMNS,
} as const satisfies DatabaseColumns<PostgresDatabase>;

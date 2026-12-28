import {
  AGENT_ACCOUNT_COLUMNS,
  type AgentAccountTable,
} from "@repo/db/sqlite/tables/agent-account.table";
import {
  ARCHIVE_RUN_COLUMNS,
  type ArchiveRunTable,
} from "@repo/db/sqlite/tables/archive-run.table";
import {
  AUTOMATION_OCCURRENCE_COLUMNS,
  type AutomationOccurrenceTable,
} from "@repo/db/sqlite/tables/automation-occurrence.table";
import {
  AUTOMATION_OUTBOX_TARGET_COLUMNS,
  type AutomationOutboxTargetTable,
} from "@repo/db/sqlite/tables/automation-outbox-target.table";
import {
  AUTOMATION_OUTBOX_COLUMNS,
  type AutomationOutboxTable,
} from "@repo/db/sqlite/tables/automation-outbox.table";
import {
  AUTOMATION_COLUMNS,
  type AutomationTable,
} from "@repo/db/sqlite/tables/automation.table";
import {
  CODE_SWITCH_COLUMNS,
  type CodeSwitchTable,
} from "@repo/db/sqlite/tables/code-switch.table";
import {
  COMMENT_OUTBOX_TARGET_COLUMNS,
  type CommentOutboxTargetTable,
} from "@repo/db/sqlite/tables/comment-outbox-target.table";
import {
  COMMENT_OUTBOX_COLUMNS,
  type CommentOutboxTable,
} from "@repo/db/sqlite/tables/comment-outbox.table";
import {
  COMMENT_READ_MARK_COLUMNS,
  type CommentReadMarkTable,
} from "@repo/db/sqlite/tables/comment-read-mark.table";
import {
  COMMENT_RESOLUTION_OUTBOX_COLUMNS,
  type CommentResolutionOutboxTable,
} from "@repo/db/sqlite/tables/comment-resolution-outbox.table";
import {
  CONVERSATION_UPLOAD_COLUMNS,
  type ConversationUploadTable,
} from "@repo/db/sqlite/tables/conversation-upload.table";
import {
  COST_CONVERSATION_FILE_COLUMNS,
  type CostConversationFileTable,
} from "@repo/db/sqlite/tables/cost-conversation-file.table";
import {
  COST_CURSOR_COLUMNS,
  type CostCursorTable,
} from "@repo/db/sqlite/tables/cost-cursor.table";
import {
  COST_ENTRY_COLUMNS,
  type CostEntryTable,
} from "@repo/db/sqlite/tables/cost-entry.table";
import {
  COST_EXCHANGE_COLUMNS,
  type CostExchangeTable,
  COST_SESSION_COLUMNS,
  type CostSessionTable,
  COST_SESSION_SENT_COLUMNS,
  type CostSessionSentTable,
  COST_SLOT_OUTBOX_COLUMNS,
  type CostSlotOutboxTable,
  COST_FORGET_OUTBOX_COLUMNS,
  type CostForgetOutboxTable,
} from "@repo/db/sqlite/tables/cost-exchange.table";
import {
  COST_GAP_COLUMNS,
  type CostGapTable,
} from "@repo/db/sqlite/tables/cost-gap.table";
import {
  COST_LEFT_CONVERSATION_COLUMNS,
  type CostLeftConversationTable,
} from "@repo/db/sqlite/tables/cost-left-conversation.table";
import {
  COST_PLACE_COLUMNS,
  type CostPlaceTable,
} from "@repo/db/sqlite/tables/cost-place.table";
import {
  COST_SLOT_COLUMNS,
  type CostSlotTable,
} from "@repo/db/sqlite/tables/cost-slot.table";
import {
  COST_SPACE_COLUMNS,
  type CostSpaceTable,
} from "@repo/db/sqlite/tables/cost-space.table";
import {
  DOCUMENT_FILE_COLUMNS,
  type DocumentFileTable,
} from "@repo/db/sqlite/tables/document-file.table";
import {
  DOCUMENT_OUTBOX_COLUMNS,
  DOCUMENT_OUTBOX_TARGET_COLUMNS,
  type DocumentOutboxTable,
  type DocumentOutboxTargetTable,
} from "@repo/db/sqlite/tables/document-outbox.table";
import {
  FLOW_CONVERSATION_COLUMNS,
  type FlowConversationTable,
} from "@repo/db/sqlite/tables/flow-conversation.table";
import {
  FLOW_RUN_STEP_COLUMNS,
  type FlowRunStepTable,
} from "@repo/db/sqlite/tables/flow-run-step.table";
import {
  FLOW_RUN_COLUMNS,
  type FlowRunTable,
} from "@repo/db/sqlite/tables/flow-run.table";
import {
  FLOW_STEP_ATTEMPT_COLUMNS,
  type FlowStepAttemptTable,
} from "@repo/db/sqlite/tables/flow-step-attempt.table";
import {
  FRICTION_UPLOAD_COLUMNS,
  type FrictionUploadTable,
} from "@repo/db/sqlite/tables/friction-upload.table";
import {
  KNOWN_LABEL_NAME_COLUMNS,
  type KnownLabelNameTable,
} from "@repo/db/sqlite/tables/known-label-name.table";
import {
  TASK_LABEL_OUTBOX_COLUMNS,
  type TaskLabelOutboxTable,
  KNOWN_LABEL_NAME_OUTBOX_COLUMNS,
  type KnownLabelNameOutboxTable,
  LABEL_OUTBOX_TARGET_COLUMNS,
  type LabelOutboxTargetTable,
} from "@repo/db/sqlite/tables/label-outbox.table";
import {
  LANE_WORKTREE_COLUMNS,
  type LaneWorktreeTable,
} from "@repo/db/sqlite/tables/lane-worktree.table";
import {
  LEFT_OUT_TOOL_COLUMNS,
  type LeftOutToolTable,
} from "@repo/db/sqlite/tables/left-out-tool.table";
import {
  LOAD_ANNOTATION_COLUMNS,
  type LoadAnnotationTable,
} from "@repo/db/sqlite/tables/load-annotation.table";
import {
  LOAD_HOUR_COLUMNS,
  type LoadHourTable,
} from "@repo/db/sqlite/tables/load-hour.table";
import {
  LOAD_MINUTE_COLUMNS,
  type LoadMinuteTable,
} from "@repo/db/sqlite/tables/load-minute.table";
import {
  LOAD_UPLOAD_COLUMNS,
  type LoadUploadTable,
} from "@repo/db/sqlite/tables/load-upload.table";
import {
  MEMBER_COMMENT_THREAD_COLUMNS,
  type MemberCommentThreadTable,
} from "@repo/db/sqlite/tables/member-comment-thread.table";
import {
  MEMBER_COMMENT_COLUMNS,
  type MemberCommentTable,
} from "@repo/db/sqlite/tables/member-comment.table";
import {
  MEMBER_DIRECTORY_COLUMNS,
  type MemberDirectoryTable,
} from "@repo/db/sqlite/tables/member-directory.table";
import {
  MEMBER_DOCUMENT_COPY_COLUMNS,
  type MemberDocumentCopyTable,
} from "@repo/db/sqlite/tables/member-document-copy.table";
import {
  MEMBER_DOCUMENT_COLUMNS,
  type MemberDocumentTable,
} from "@repo/db/sqlite/tables/member-document.table";
import {
  MEMBER_TASK_ACTIVITY_COLUMNS,
  type MemberTaskActivityTable,
} from "@repo/db/sqlite/tables/member-task-activity.table";
import {
  MEMBER_TASK_OUTSIDE_COLUMNS,
  type MemberTaskOutsideTable,
} from "@repo/db/sqlite/tables/member-task-outside.table";
import {
  MEMBER_TASK_COLUMNS,
  type MemberTaskTable,
} from "@repo/db/sqlite/tables/member-task.table";
import {
  NEW_FLOW_COLUMNS,
  type NewFlowTable,
} from "@repo/db/sqlite/tables/new-flow.table";
import {
  NOTIFIED_COMMENT_CURSOR_COLUMNS,
  type NotifiedCommentCursorTable,
} from "@repo/db/sqlite/tables/notified-comment-cursor.table";
import {
  NOTIFIED_COMMENT_COLUMNS,
  type NotifiedCommentTable,
} from "@repo/db/sqlite/tables/notified-comment.table";
import {
  NOTIFIED_STORAGE_ALERT_COLUMNS,
  type NotifiedStorageAlertTable,
} from "@repo/db/sqlite/tables/notified-storage-alert.table";
import {
  PICKED_UP_TASK_COLUMNS,
  type PickedUpTaskTable,
} from "@repo/db/sqlite/tables/picked-up-task.table";
import {
  PORT_RANGE_COLUMNS,
  type PortRangeTable,
} from "@repo/db/sqlite/tables/port-range.table";
import {
  PREFERENCE_COLUMNS,
  type PreferenceTable,
} from "@repo/db/sqlite/tables/preference.table";
import {
  REPO_COLUMNS,
  type RepoTable,
} from "@repo/db/sqlite/tables/repo.table";
import {
  RESTORE_RUN_COLUMNS,
  type RestoreRunTable,
} from "@repo/db/sqlite/tables/restore-run.table";
import {
  RETURNED_TASK_COLUMNS,
  type ReturnedTaskTable,
} from "@repo/db/sqlite/tables/returned-task.table";
import {
  RUN_BRANCH_COLUMNS,
  type RunBranchTable,
} from "@repo/db/sqlite/tables/run-branch.table";
import {
  SCRIPT_RUN_COLUMNS,
  type ScriptRunTable,
} from "@repo/db/sqlite/tables/script-run.table";
import {
  SESSION_ACCOUNT_COLUMNS,
  type SessionAccountChoiceTable,
} from "@repo/db/sqlite/tables/session-account-choice.table";
import {
  SESSION_EVENT_COLUMNS,
  type SessionEventTable,
} from "@repo/db/sqlite/tables/session-event.table";
import {
  SESSION_SCREEN_COLUMNS,
  type SessionScreenTable,
} from "@repo/db/sqlite/tables/session-screen.table";
import {
  SESSION_COLUMNS,
  type SessionTable,
} from "@repo/db/sqlite/tables/session.table";
import {
  SHARED_TASK_NAME_COLUMNS,
  type SharedTaskNameTable,
} from "@repo/db/sqlite/tables/shared-task-name.table";
import {
  SKILL_USE_UPLOAD_COLUMNS,
  type SkillUseUploadTable,
} from "@repo/db/sqlite/tables/skill-use-upload.table";
import {
  SPACE_ACCOUNT_COLUMNS,
  type SpaceAccountTable,
} from "@repo/db/sqlite/tables/space-account.table";
import {
  STEP_SCRIPT_RUN_COLUMNS,
  type StepScriptRunTable,
} from "@repo/db/sqlite/tables/step-script-run.table";
import {
  SYNC_ORGANISATION_COLUMNS,
  type SyncOrganisationTable,
} from "@repo/db/sqlite/tables/sync-organisation.table";
import {
  SYNC_UNSENT_WRITE_COLUMNS,
  type SyncUnsentWriteTable,
} from "@repo/db/sqlite/tables/sync-unsent-write.table";
import {
  SYNC_WITHDRAWAL_COLUMNS,
  type SyncWithdrawalTable,
} from "@repo/db/sqlite/tables/sync-withdrawal.table";
import {
  TASK_ACTIVITY_OUTBOX_TARGET_COLUMNS,
  type TaskActivityOutboxTargetTable,
} from "@repo/db/sqlite/tables/task-activity-outbox-target.table";
import {
  TASK_ACTIVITY_OUTBOX_COLUMNS,
  type TaskActivityOutboxTable,
} from "@repo/db/sqlite/tables/task-activity-outbox.table";
import {
  TASK_LABEL_COLUMNS,
  type TaskLabelTable,
} from "@repo/db/sqlite/tables/task-label.table";
import {
  TASK_OUTBOX_TARGET_COLUMNS,
  type TaskOutboxTargetTable,
} from "@repo/db/sqlite/tables/task-outbox-target.table";
import {
  TASK_OUTBOX_COLUMNS,
  type TaskOutboxTable,
} from "@repo/db/sqlite/tables/task-outbox.table";
import {
  TASK_PANEL_COLUMNS,
  type TaskPanelTable,
} from "@repo/db/sqlite/tables/task-panel.table";
import {
  TOOL_CALL_COLUMNS,
  type ToolCallTable,
} from "@repo/db/sqlite/tables/tool-call.table";
import {
  TRUSTED_SCRIPT_COLUMNS,
  type TrustedScriptTable,
} from "@repo/db/sqlite/tables/trusted-script.table";
import {
  WORKTREE_COLUMNS,
  type WorktreeTable,
} from "@repo/db/sqlite/tables/worktree.table";
import {
  SYNCED_COLUMNS,
  type SyncedDatabase,
} from "@repo/db/synced/synced.database";
import type { DatabaseColumns } from "@repo/db/table-columns/table-columns";

export interface HostTables {
  preference: PreferenceTable;
  repo: RepoTable;
  worktree: WorktreeTable;
  lane_worktree: LaneWorktreeTable;
  trusted_script: TrustedScriptTable;
  port_range: PortRangeTable;
  script_run: ScriptRunTable;
  session: SessionTable;
  session_event: SessionEventTable;
  archive_run: ArchiveRunTable;
  code_switch: CodeSwitchTable;
  run_branch: RunBranchTable;
  restore_run: RestoreRunTable;
  task_outbox: TaskOutboxTable;
  task_outbox_target: TaskOutboxTargetTable;
  comment_outbox: CommentOutboxTable;
  comment_outbox_target: CommentOutboxTargetTable;
  document_outbox: DocumentOutboxTable;
  document_outbox_target: DocumentOutboxTargetTable;
  document_file: DocumentFileTable;
  sync_organisation: SyncOrganisationTable;
  sync_withdrawal: SyncWithdrawalTable;
  returned_task: ReturnedTaskTable;
  agent_account: AgentAccountTable;
  space_account: SpaceAccountTable;
  session_account_choice: SessionAccountChoiceTable;
  automation: AutomationTable;
  automation_occurrence: AutomationOccurrenceTable;
  automation_outbox: AutomationOutboxTable;
  automation_outbox_target: AutomationOutboxTargetTable;
  sync_unsent_write: SyncUnsentWriteTable;
  member_directory: MemberDirectoryTable;
  member_task: MemberTaskTable;
  member_document: MemberDocumentTable;
  member_task_outside: MemberTaskOutsideTable;
  member_comment_thread: MemberCommentThreadTable;
  member_comment: MemberCommentTable;
  comment_resolution_outbox: CommentResolutionOutboxTable;
  comment_read_mark: CommentReadMarkTable;
  picked_up_task: PickedUpTaskTable;
  member_document_copy: MemberDocumentCopyTable;
  conversation_upload: ConversationUploadTable;
  session_screen: SessionScreenTable;
  notified_comment: NotifiedCommentTable;
  notified_comment_cursor: NotifiedCommentCursorTable;
  task_label: TaskLabelTable;
  known_label_name: KnownLabelNameTable;
  known_label_name_outbox: KnownLabelNameOutboxTable;
  task_label_outbox: TaskLabelOutboxTable;
  label_outbox_target: LabelOutboxTargetTable;
  task_panel: TaskPanelTable;
  flow_run: FlowRunTable;
  flow_run_step: FlowRunStepTable;
  flow_step_attempt: FlowStepAttemptTable;
  load_minute: LoadMinuteTable;
  load_hour: LoadHourTable;
  load_annotation: LoadAnnotationTable;
  load_upload: LoadUploadTable;
  skill_use_upload: SkillUseUploadTable;
  cost_place: CostPlaceTable;
  cost_entry: CostEntryTable;
  cost_slot: CostSlotTable;
  cost_cursor: CostCursorTable;
  cost_space: CostSpaceTable;
  cost_gap: CostGapTable;
  cost_left_conversation: CostLeftConversationTable;
  cost_conversation_file: CostConversationFileTable;
  shared_task_name: SharedTaskNameTable;
  cost_session_sent: CostSessionSentTable;
  cost_session: CostSessionTable;
  cost_forget_outbox: CostForgetOutboxTable;
  cost_slot_outbox: CostSlotOutboxTable;
  cost_exchange: CostExchangeTable;
  friction_upload: FrictionUploadTable;
  notified_storage_alert: NotifiedStorageAlertTable;
  new_flow: NewFlowTable;
  flow_conversation: FlowConversationTable;
  step_script_run: StepScriptRunTable;
  tool_call: ToolCallTable;
  left_out_tool: LeftOutToolTable;
  task_activity_outbox: TaskActivityOutboxTable;
  task_activity_outbox_target: TaskActivityOutboxTargetTable;
  member_task_activity: MemberTaskActivityTable;
}

export type SqliteDatabase = SyncedDatabase & HostTables;

export const SQLITE_COLUMNS = {
  ...SYNCED_COLUMNS,
  preference: PREFERENCE_COLUMNS,
  repo: REPO_COLUMNS,
  worktree: WORKTREE_COLUMNS,
  lane_worktree: LANE_WORKTREE_COLUMNS,
  trusted_script: TRUSTED_SCRIPT_COLUMNS,
  port_range: PORT_RANGE_COLUMNS,
  script_run: SCRIPT_RUN_COLUMNS,
  session: SESSION_COLUMNS,
  session_event: SESSION_EVENT_COLUMNS,
  archive_run: ARCHIVE_RUN_COLUMNS,
  code_switch: CODE_SWITCH_COLUMNS,
  run_branch: RUN_BRANCH_COLUMNS,
  restore_run: RESTORE_RUN_COLUMNS,
  task_outbox: TASK_OUTBOX_COLUMNS,
  task_outbox_target: TASK_OUTBOX_TARGET_COLUMNS,
  comment_outbox: COMMENT_OUTBOX_COLUMNS,
  comment_outbox_target: COMMENT_OUTBOX_TARGET_COLUMNS,
  document_outbox: DOCUMENT_OUTBOX_COLUMNS,
  document_outbox_target: DOCUMENT_OUTBOX_TARGET_COLUMNS,
  document_file: DOCUMENT_FILE_COLUMNS,
  sync_organisation: SYNC_ORGANISATION_COLUMNS,
  sync_withdrawal: SYNC_WITHDRAWAL_COLUMNS,
  returned_task: RETURNED_TASK_COLUMNS,
  agent_account: AGENT_ACCOUNT_COLUMNS,
  space_account: SPACE_ACCOUNT_COLUMNS,
  session_account_choice: SESSION_ACCOUNT_COLUMNS,
  automation: AUTOMATION_COLUMNS,
  automation_occurrence: AUTOMATION_OCCURRENCE_COLUMNS,
  automation_outbox: AUTOMATION_OUTBOX_COLUMNS,
  automation_outbox_target: AUTOMATION_OUTBOX_TARGET_COLUMNS,
  sync_unsent_write: SYNC_UNSENT_WRITE_COLUMNS,
  member_directory: MEMBER_DIRECTORY_COLUMNS,
  member_task: MEMBER_TASK_COLUMNS,
  member_document: MEMBER_DOCUMENT_COLUMNS,
  member_task_outside: MEMBER_TASK_OUTSIDE_COLUMNS,
  member_comment_thread: MEMBER_COMMENT_THREAD_COLUMNS,
  member_comment: MEMBER_COMMENT_COLUMNS,
  comment_resolution_outbox: COMMENT_RESOLUTION_OUTBOX_COLUMNS,
  comment_read_mark: COMMENT_READ_MARK_COLUMNS,
  picked_up_task: PICKED_UP_TASK_COLUMNS,
  member_document_copy: MEMBER_DOCUMENT_COPY_COLUMNS,
  conversation_upload: CONVERSATION_UPLOAD_COLUMNS,
  session_screen: SESSION_SCREEN_COLUMNS,
  notified_comment: NOTIFIED_COMMENT_COLUMNS,
  notified_comment_cursor: NOTIFIED_COMMENT_CURSOR_COLUMNS,
  task_label: TASK_LABEL_COLUMNS,
  known_label_name: KNOWN_LABEL_NAME_COLUMNS,
  known_label_name_outbox: KNOWN_LABEL_NAME_OUTBOX_COLUMNS,
  task_label_outbox: TASK_LABEL_OUTBOX_COLUMNS,
  label_outbox_target: LABEL_OUTBOX_TARGET_COLUMNS,
  task_panel: TASK_PANEL_COLUMNS,
  flow_run: FLOW_RUN_COLUMNS,
  flow_run_step: FLOW_RUN_STEP_COLUMNS,
  flow_step_attempt: FLOW_STEP_ATTEMPT_COLUMNS,
  load_minute: LOAD_MINUTE_COLUMNS,
  load_hour: LOAD_HOUR_COLUMNS,
  load_annotation: LOAD_ANNOTATION_COLUMNS,
  load_upload: LOAD_UPLOAD_COLUMNS,
  skill_use_upload: SKILL_USE_UPLOAD_COLUMNS,
  cost_place: COST_PLACE_COLUMNS,
  cost_entry: COST_ENTRY_COLUMNS,
  cost_slot: COST_SLOT_COLUMNS,
  cost_cursor: COST_CURSOR_COLUMNS,
  cost_space: COST_SPACE_COLUMNS,
  cost_gap: COST_GAP_COLUMNS,
  cost_left_conversation: COST_LEFT_CONVERSATION_COLUMNS,
  cost_conversation_file: COST_CONVERSATION_FILE_COLUMNS,
  shared_task_name: SHARED_TASK_NAME_COLUMNS,
  cost_session_sent: COST_SESSION_SENT_COLUMNS,
  cost_session: COST_SESSION_COLUMNS,
  cost_forget_outbox: COST_FORGET_OUTBOX_COLUMNS,
  cost_slot_outbox: COST_SLOT_OUTBOX_COLUMNS,
  cost_exchange: COST_EXCHANGE_COLUMNS,
  friction_upload: FRICTION_UPLOAD_COLUMNS,
  notified_storage_alert: NOTIFIED_STORAGE_ALERT_COLUMNS,
  new_flow: NEW_FLOW_COLUMNS,
  flow_conversation: FLOW_CONVERSATION_COLUMNS,
  step_script_run: STEP_SCRIPT_RUN_COLUMNS,
  tool_call: TOOL_CALL_COLUMNS,
  left_out_tool: LEFT_OUT_TOOL_COLUMNS,
  task_activity_outbox: TASK_ACTIVITY_OUTBOX_COLUMNS,
  task_activity_outbox_target: TASK_ACTIVITY_OUTBOX_TARGET_COLUMNS,
  member_task_activity: MEMBER_TASK_ACTIVITY_COLUMNS,
} as const satisfies DatabaseColumns<SqliteDatabase>;

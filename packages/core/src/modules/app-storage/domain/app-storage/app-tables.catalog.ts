const QUEUE = "holds what waits to be sent, so removing it would lose a change";

const UNDO =
  "holds the removals that wait, so removing it would lose the time to undo them";

const WORK = "holds the tasks, and what the user wrote in them";

const PLAYS = "says what each run of a flow did, which its task shows";

const RESUMES =
  "says where the app was, so it goes on from there after a restart";

const CHOICES = "holds what the user chose";

const SERVERS =
  "says who is in an organisation and what it decided, so the app works offline";

const MOVES =
  "says what is kept only on the server of an organisation, so removing it would lose the way back";

const SCHEMA = "says which migrations this database went through";

export const APP_TABLES: Readonly<Record<string, string>> = {
  agent_account: CHOICES,
  archive_run: RESUMES,
  automation: WORK,
  automation_occurrence: PLAYS,
  automation_outbox: QUEUE,
  automation_outbox_target: QUEUE,
  code_switch: RESUMES,
  comment: WORK,
  comment_outbox: QUEUE,
  comment_outbox_target: QUEUE,
  comment_read_mark: WORK,
  comment_resolution_outbox: QUEUE,
  comment_thread: WORK,
  conversation_masked_places: QUEUE,
  conversation_side_upload: QUEUE,
  conversation_upload: QUEUE,
  document: WORK,
  document_file: WORK,
  document_outbox: QUEUE,
  document_outbox_target: QUEUE,
  flow_conversation: PLAYS,
  flow_run: PLAYS,
  flow_run_step: PLAYS,
  flow_step_attempt: PLAYS,
  friction_upload: QUEUE,
  known_label_name: WORK,
  known_label_name_outbox: QUEUE,
  kysely_migration: SCHEMA,
  kysely_migration_lock: SCHEMA,
  label_outbox_target: QUEUE,
  lane_worktree: WORK,
  left_out_tool: CHOICES,
  member_directory: SERVERS,
  new_flow: PLAYS,
  notified_comment: RESUMES,
  notified_comment_cursor: RESUMES,
  notified_storage_alert: RESUMES,
  notifier_tool: CHOICES,
  picked_up_task: WORK,
  port_range: RESUMES,
  preference: CHOICES,
  repo: WORK,
  restore_run: RESUMES,
  returned_task: WORK,
  run_branch: PLAYS,
  send_rules: SERVERS,
  sending_state: QUEUE,
  session: WORK,
  session_account_choice: CHOICES,
  session_screen: RESUMES,
  skill_use_upload: QUEUE,
  space_account: CHOICES,
  storage_measure: RESUMES,
  storage_move: MOVES,
  storage_move_proof: MOVES,
  storage_pending_removal: UNDO,
  sync_organisation: SERVERS,
  sync_unsent_write: QUEUE,
  sync_withdrawal: QUEUE,
  task: WORK,
  task_activity: WORK,
  task_activity_outbox: QUEUE,
  task_activity_outbox_target: QUEUE,
  task_label: WORK,
  task_label_outbox: QUEUE,
  task_outbox: QUEUE,
  task_outbox_target: QUEUE,
  task_panel: RESUMES,
  worktree: WORK,
};

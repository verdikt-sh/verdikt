import type { Migrations } from "@repo/db/migrator/database-migrator";
import * as createPreference from "@repo/db/sqlite/migrations/0001-create-preference";
import * as createStrictPreference from "@repo/db/sqlite/migrations/0002-create-strict-preference";
import * as copyPreferenceRows from "@repo/db/sqlite/migrations/0003-copy-preference-rows";
import * as replacePreference from "@repo/db/sqlite/migrations/0004-replace-preference";
import * as createRepo from "@repo/db/sqlite/migrations/0005-create-repo";
import * as createTask from "@repo/db/sqlite/migrations/0006-create-task";
import * as createWorktree from "@repo/db/sqlite/migrations/0007-create-worktree";
import * as createTrustedScript from "@repo/db/sqlite/migrations/0008-create-trusted-script";
import * as createPortRange from "@repo/db/sqlite/migrations/0009-create-port-range";
import * as createScriptRun from "@repo/db/sqlite/migrations/0010-create-script-run";
import * as addTaskState from "@repo/db/sqlite/migrations/0011-add-task-state";
import * as createSession from "@repo/db/sqlite/migrations/0012-create-session";
import * as addSessionStatus from "@repo/db/sqlite/migrations/0013-add-session-status";
import * as createSessionEvent from "@repo/db/sqlite/migrations/0014-create-session-event";
import * as addSessionConversationFile from "@repo/db/sqlite/migrations/0015-add-session-conversation-file";
import * as addTaskPinned from "@repo/db/sqlite/migrations/0016-add-task-pinned";
import * as addSessionMarkedUnread from "@repo/db/sqlite/migrations/0017-add-session-marked-unread";
import * as createOutsideDocument from "@repo/db/sqlite/migrations/0018-create-outside-document";
import * as createComment from "@repo/db/sqlite/migrations/0019-create-comment";
import * as addTaskArchive from "@repo/db/sqlite/migrations/0020-add-task-archive";
import * as addSessionArchivedAt from "@repo/db/sqlite/migrations/0021-add-session-archived-at";
import * as createArchiveRun from "@repo/db/sqlite/migrations/0022-create-archive-run";
import * as createRestoreRun from "@repo/db/sqlite/migrations/0023-create-restore-run";
import * as addRestoreRunKind from "@repo/db/sqlite/migrations/0024-add-restore-run-kind";
import * as createTaskOutbox from "@repo/db/sqlite/migrations/0025-create-task-outbox";
import * as createCommentOutbox from "@repo/db/sqlite/migrations/0026-create-comment-outbox";
import * as createSyncOrganisation from "@repo/db/sqlite/migrations/0027-create-sync-organisation";
import * as createDocument from "@repo/db/sqlite/migrations/0028-create-document";
import * as createDocumentOutbox from "@repo/db/sqlite/migrations/0029-create-document-outbox";
import * as createMemberDirectory from "@repo/db/sqlite/migrations/0030-create-member-directory";
import * as createMemberTask from "@repo/db/sqlite/migrations/0031-create-member-task";
import * as createMemberComment from "@repo/db/sqlite/migrations/0032-create-member-comment";
import * as resetPullCursor from "@repo/db/sqlite/migrations/0033-reset-pull-cursor";
import * as createSharedFolder from "@repo/db/sqlite/migrations/0034-create-shared-folder";
import * as createMemberDocumentCopy from "@repo/db/sqlite/migrations/0035-create-member-document-copy";
import * as createConversationUpload from "@repo/db/sqlite/migrations/0036-create-conversation-upload";
import * as createSessionScreen from "@repo/db/sqlite/migrations/0037-create-session-screen";
import * as addRepoRemote from "@repo/db/sqlite/migrations/0038-add-repo-remote";
import * as createPickedUpTask from "@repo/db/sqlite/migrations/0039-create-picked-up-task";
import * as addPickedUpTaskFolder from "@repo/db/sqlite/migrations/0040-add-picked-up-task-folder";
import * as shareMemberTaskState from "@repo/db/sqlite/migrations/0041-share-member-task-state";
import * as pullMemberTaskState from "@repo/db/sqlite/migrations/0042-pull-member-task-state";
import * as createNotifiedCommentCursor from "@repo/db/sqlite/migrations/0043-create-notified-comment-cursor";
import * as createCommentReadMark from "@repo/db/sqlite/migrations/0044-create-comment-read-mark";
import * as createTaskPanel from "@repo/db/sqlite/migrations/0045-create-task-panel";
import * as createFlowRun from "@repo/db/sqlite/migrations/0046-create-flow-run";
import * as addSessionStepStart from "@repo/db/sqlite/migrations/0047-add-session-step-start";
import * as dropOutsideDocument from "@repo/db/sqlite/migrations/0048-drop-outside-document";
import * as addFlowRunNextSession from "@repo/db/sqlite/migrations/0049-add-flow-run-next-session";
import * as createLoadHistory from "@repo/db/sqlite/migrations/0050-create-load-history";
import * as addPickedUpTaskState from "@repo/db/sqlite/migrations/0051-add-picked-up-task-state";
import * as turnOffPutDownAndEndedPickedUpTasks from "@repo/db/sqlite/migrations/0052-turn-off-put-down-and-ended-picked-up-tasks";
import * as createSkillUseUpload from "@repo/db/sqlite/migrations/0053-create-skill-use-upload";
import * as dropSyncOrganisationOneAttached from "@repo/db/sqlite/migrations/0054-drop-sync-organisation-one-attached";
import * as currentOrganisationFromAttached from "@repo/db/sqlite/migrations/0055-current-organisation-from-attached";
import * as addSyncOrganisationLeavingAt from "@repo/db/sqlite/migrations/0056-add-sync-organisation-leaving-at";
import * as addLoadUploadSentGroup from "@repo/db/sqlite/migrations/0057-add-load-upload-sent-group";
import * as createFrictionUpload from "@repo/db/sqlite/migrations/0058-create-friction-upload";
import * as pullEveryDocumentKind from "@repo/db/sqlite/migrations/0059-pull-every-document-kind";
import * as createNotifiedStorageAlert from "@repo/db/sqlite/migrations/0060-create-notified-storage-alert";
import * as createFlowRunRecords from "@repo/db/sqlite/migrations/0061-create-flow-run-records";
import * as copyFlowRunChains from "@repo/db/sqlite/migrations/0062-copy-flow-run-chains";
import * as dropFlowRunChain from "@repo/db/sqlite/migrations/0063-drop-flow-run-chain";
import * as createStepScriptRun from "@repo/db/sqlite/migrations/0064-create-step-script-run";
import * as createTaskActivity from "@repo/db/sqlite/migrations/0065-create-task-activity";
import * as createSessionSharedConversation from "@repo/db/sqlite/migrations/0066-create-session-shared-conversation";
import * as copySessionRows from "@repo/db/sqlite/migrations/0067-copy-session-rows";
import * as replaceSession from "@repo/db/sqlite/migrations/0068-replace-session";
import * as addFlowRunPausedAt from "@repo/db/sqlite/migrations/0069-add-flow-run-paused-at";
import * as addFlowRunStepAnswer from "@repo/db/sqlite/migrations/0070-add-flow-run-step-answer";
import * as addWorktreeKind from "@repo/db/sqlite/migrations/0071-add-worktree-kind";
import * as createNewFlow from "@repo/db/sqlite/migrations/0072-create-new-flow";
import * as createFlowChange from "@repo/db/sqlite/migrations/0073-create-flow-change";
import * as addFlowRunKeptResults from "@repo/db/sqlite/migrations/0074-add-flow-run-kept-results";
import * as addFlowRunKey from "@repo/db/sqlite/migrations/0075-add-flow-run-key";
import * as addSessionStepEnv from "@repo/db/sqlite/migrations/0076-add-session-step-env";
import * as addFlowRunStepBudgetReached from "@repo/db/sqlite/migrations/0077-add-flow-run-step-budget-reached";
import * as createFlowEventBudgetReached from "@repo/db/sqlite/migrations/0078-create-flow-event-budget-reached";
import * as copyFlowEventRows from "@repo/db/sqlite/migrations/0079-copy-flow-event-rows";
import * as replaceFlowEvent from "@repo/db/sqlite/migrations/0080-replace-flow-event";
import * as createStepScriptRunBudget from "@repo/db/sqlite/migrations/0081-create-step-script-run-budget";
import * as copyStepScriptRunRows from "@repo/db/sqlite/migrations/0082-copy-step-script-run-rows";
import * as replaceStepScriptRun from "@repo/db/sqlite/migrations/0083-replace-step-script-run";
import * as addFlowRunStepFailure from "@repo/db/sqlite/migrations/0084-add-flow-run-step-failure";
import * as createLaneWorktree from "@repo/db/sqlite/migrations/0085-create-lane-worktree";
import * as addSessionLaneId from "@repo/db/sqlite/migrations/0086-add-session-lane-id";
import * as addFlowRunStepMerge from "@repo/db/sqlite/migrations/0087-add-flow-run-step-merge";
import * as addSessionAgent from "@repo/db/sqlite/migrations/0088-add-session-agent";
import * as addFlowRunParent from "@repo/db/sqlite/migrations/0089-add-flow-run-parent";
import * as addFlowRunStepWorkflowRun from "@repo/db/sqlite/migrations/0090-add-flow-run-step-workflow-run";
import * as addMemberDirectoryEmail from "@repo/db/sqlite/migrations/0091-add-member-directory-email";

export const sqliteMigrations: Migrations = {
  "0001-create-preference": createPreference,
  "0002-create-strict-preference": createStrictPreference,
  "0003-copy-preference-rows": copyPreferenceRows,
  "0004-replace-preference": replacePreference,
  "0005-create-repo": createRepo,
  "0006-create-task": createTask,
  "0007-create-worktree": createWorktree,
  "0008-create-trusted-script": createTrustedScript,
  "0009-create-port-range": createPortRange,
  "0010-create-script-run": createScriptRun,
  "0011-add-task-state": addTaskState,
  "0012-create-session": createSession,
  "0013-add-session-status": addSessionStatus,
  "0014-create-session-event": createSessionEvent,
  "0015-add-session-conversation-file": addSessionConversationFile,
  "0016-add-task-pinned": addTaskPinned,
  "0017-add-session-marked-unread": addSessionMarkedUnread,
  "0018-create-outside-document": createOutsideDocument,
  "0019-create-comment": createComment,
  "0020-add-task-archive": addTaskArchive,
  "0021-add-session-archived-at": addSessionArchivedAt,
  "0022-create-archive-run": createArchiveRun,
  "0023-create-restore-run": createRestoreRun,
  "0024-add-restore-run-kind": addRestoreRunKind,
  "0025-create-task-outbox": createTaskOutbox,
  "0026-create-comment-outbox": createCommentOutbox,
  "0027-create-sync-organisation": createSyncOrganisation,
  "0028-create-document": createDocument,
  "0029-create-document-outbox": createDocumentOutbox,
  "0030-create-member-directory": createMemberDirectory,
  "0031-create-member-task": createMemberTask,
  "0032-create-member-comment": createMemberComment,
  "0033-reset-pull-cursor": resetPullCursor,
  "0034-create-shared-folder": createSharedFolder,
  "0035-create-member-document-copy": createMemberDocumentCopy,
  "0036-create-conversation-upload": createConversationUpload,
  "0037-create-session-screen": createSessionScreen,
  "0038-add-repo-remote": addRepoRemote,
  "0039-create-picked-up-task": createPickedUpTask,
  "0040-add-picked-up-task-folder": addPickedUpTaskFolder,
  "0041-share-member-task-state": shareMemberTaskState,
  "0042-pull-member-task-state": pullMemberTaskState,
  "0043-create-notified-comment-cursor": createNotifiedCommentCursor,
  "0044-create-comment-read-mark": createCommentReadMark,
  "0045-create-task-panel": createTaskPanel,
  "0046-create-flow-run": createFlowRun,
  "0047-add-session-step-start": addSessionStepStart,
  "0048-drop-outside-document": dropOutsideDocument,
  "0049-add-flow-run-next-session": addFlowRunNextSession,
  "0050-create-load-history": createLoadHistory,
  "0051-add-picked-up-task-state": addPickedUpTaskState,
  "0052-turn-off-put-down-and-ended-picked-up-tasks":
    turnOffPutDownAndEndedPickedUpTasks,
  "0053-create-skill-use-upload": createSkillUseUpload,
  "0054-drop-sync-organisation-one-attached": dropSyncOrganisationOneAttached,
  "0055-current-organisation-from-attached": currentOrganisationFromAttached,
  "0056-add-sync-organisation-leaving-at": addSyncOrganisationLeavingAt,
  "0057-add-load-upload-sent-group": addLoadUploadSentGroup,
  "0058-create-friction-upload": createFrictionUpload,
  "0059-pull-every-document-kind": pullEveryDocumentKind,
  "0060-create-notified-storage-alert": createNotifiedStorageAlert,
  "0061-create-flow-run-records": createFlowRunRecords,
  "0062-copy-flow-run-chains": copyFlowRunChains,
  "0063-drop-flow-run-chain": dropFlowRunChain,
  "0064-create-step-script-run": createStepScriptRun,
  "0065-create-task-activity": createTaskActivity,
  "0066-create-session-shared-conversation": createSessionSharedConversation,
  "0067-copy-session-rows": copySessionRows,
  "0068-replace-session": replaceSession,
  "0069-add-flow-run-paused-at": addFlowRunPausedAt,
  "0070-add-flow-run-step-answer": addFlowRunStepAnswer,
  "0071-add-worktree-kind": addWorktreeKind,
  "0072-create-new-flow": createNewFlow,
  "0073-create-flow-change": createFlowChange,
  "0074-add-flow-run-kept-results": addFlowRunKeptResults,
  "0075-add-flow-run-key": addFlowRunKey,
  "0076-add-session-step-env": addSessionStepEnv,
  "0077-add-flow-run-step-budget-reached": addFlowRunStepBudgetReached,
  "0078-create-flow-event-budget-reached": createFlowEventBudgetReached,
  "0079-copy-flow-event-rows": copyFlowEventRows,
  "0080-replace-flow-event": replaceFlowEvent,
  "0081-create-step-script-run-budget": createStepScriptRunBudget,
  "0082-copy-step-script-run-rows": copyStepScriptRunRows,
  "0083-replace-step-script-run": replaceStepScriptRun,
  "0084-add-flow-run-step-failure": addFlowRunStepFailure,
  "0085-create-lane-worktree": createLaneWorktree,
  "0086-add-session-lane-id": addSessionLaneId,
  "0087-add-flow-run-step-merge": addFlowRunStepMerge,
  "0088-add-session-agent": addSessionAgent,
  "0089-add-flow-run-parent": addFlowRunParent,
  "0090-add-flow-run-step-workflow-run": addFlowRunStepWorkflowRun,
  "0091-add-member-directory-email": addMemberDirectoryEmail,
};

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
import * as createFlowTables from "@repo/db/sqlite/migrations/0061-create-flow-tables";
import * as copyFlowRunChainsAndSessions from "@repo/db/sqlite/migrations/0062-copy-flow-run-chains-and-sessions";
import * as replaceFlowRunChainAndSession from "@repo/db/sqlite/migrations/0063-replace-flow-run-chain-and-session";
import * as addMemberDirectoryEmail from "@repo/db/sqlite/migrations/0064-add-member-directory-email";
import * as versionFlowRun from "@repo/db/sqlite/migrations/0065-version-flow-run";
import * as attachAttemptsToTheirStep from "@repo/db/sqlite/migrations/0066-attach-attempts-to-their-step";
import * as createFlowConversation from "@repo/db/sqlite/migrations/0067-create-flow-conversation";
import * as copyFlowConversationsAndWorktrees from "@repo/db/sqlite/migrations/0068-copy-flow-conversations-and-worktrees";
import * as replaceFlowChangeNewFlowAndWorktree from "@repo/db/sqlite/migrations/0069-replace-flow-change-new-flow-and-worktree";
import * as addRepoDisconnectedAt from "@repo/db/sqlite/migrations/0070-add-repo-disconnected-at";
import * as createSyncWithdrawal from "@repo/db/sqlite/migrations/0071-create-sync-withdrawal";
import * as addWorktreeDetachedCommit from "@repo/db/sqlite/migrations/0072-add-worktree-detached-commit";
import * as createNotifiedComment from "@repo/db/sqlite/migrations/0073-create-notified-comment";
import * as keepCommentsAlreadyHereAsNotified from "@repo/db/sqlite/migrations/0074-keep-comments-already-here-as-notified";
import * as addStartRef from "@repo/db/sqlite/migrations/0075-add-start-ref";
import * as addWorktreeLaunchNote from "@repo/db/sqlite/migrations/0076-add-worktree-launch-note";
import * as createRunCode from "@repo/db/sqlite/migrations/0077-create-run-code";
import * as createReturnedTask from "@repo/db/sqlite/migrations/0078-create-returned-task";
import * as createAgentAccount from "@repo/db/sqlite/migrations/0079-create-agent-account";
import * as createAutomation from "@repo/db/sqlite/migrations/0080-create-automation";
import * as addAutomationOccurrenceArchivedAt from "@repo/db/sqlite/migrations/0081-add-automation-occurrence-archived-at";
import * as createAutomationOutbox from "@repo/db/sqlite/migrations/0082-create-automation-outbox";
import * as queueAutomations from "@repo/db/sqlite/migrations/0083-queue-automations";
import * as createToolCall from "@repo/db/sqlite/migrations/0084-create-tool-call";
import * as nameToolCaller from "@repo/db/sqlite/migrations/0085-name-tool-caller";
import * as createLeftOutTool from "@repo/db/sqlite/migrations/0086-create-left-out-tool";
import * as placeToolCall from "@repo/db/sqlite/migrations/0087-place-tool-call";
import * as addFlowConversationKind from "@repo/db/sqlite/migrations/0088-add-flow-conversation-kind";
import * as addCommentWrittenWith from "@repo/db/sqlite/migrations/0089-add-comment-written-with";
import * as createTaskLabel from "@repo/db/sqlite/migrations/0090-create-task-label";
import * as createCosts from "@repo/db/sqlite/migrations/0091-create-costs";
import * as createCostGap from "@repo/db/sqlite/migrations/0092-create-cost-gap";
import * as createCostConversationFile from "@repo/db/sqlite/migrations/0093-create-cost-conversation-file";
import * as createKnownLabelName from "@repo/db/sqlite/migrations/0094-create-known-label-name";
import * as createLabelAndCostOutboxes from "@repo/db/sqlite/migrations/0095-create-label-and-cost-outboxes";
import * as queueLabelsAndCosts from "@repo/db/sqlite/migrations/0096-queue-labels-and-costs";
import * as createSyncUnsentWrite from "@repo/db/sqlite/migrations/0097-create-sync-unsent-write";
import * as addSyncWithdrawalSentAt from "@repo/db/sqlite/migrations/0098-add-sync-withdrawal-sent-at";
import * as addAutomationAgent from "@repo/db/sqlite/migrations/0099-add-automation-agent";
import * as createNotifierTool from "@repo/db/sqlite/migrations/0100-create-notifier-tool";
import * as nameNotifiedEvents from "@repo/db/sqlite/migrations/0101-name-notified-events";
import * as queueAutomationsChangedSignedOut from "@repo/db/sqlite/migrations/0102-queue-automations-changed-signed-out";
import * as addCostExchangeResentAt from "@repo/db/sqlite/migrations/0103-add-cost-exchange-resent-at";
import * as fillCostExchangeResentAt from "@repo/db/sqlite/migrations/0104-fill-cost-exchange-resent-at";
import * as createSendRules from "@repo/db/sqlite/migrations/0105-create-send-rules";
import * as createSendingState from "@repo/db/sqlite/migrations/0106-create-sending-state";
import * as moveLoadSharing from "@repo/db/sqlite/migrations/0107-move-load-sharing";
import * as createStoragePendingRemoval from "@repo/db/sqlite/migrations/0108-create-storage-pending-removal";
import * as addMemberDocumentOpening from "@repo/db/sqlite/migrations/0109-add-member-document-opening";
import * as countMemberDocumentsAsOpened from "@repo/db/sqlite/migrations/0110-count-member-documents-as-opened";
import * as createStorageMeasure from "@repo/db/sqlite/migrations/0111-create-storage-measure";
import * as createConversationSideUpload from "@repo/db/sqlite/migrations/0112-create-conversation-side-upload";
import * as createStorageMove from "@repo/db/sqlite/migrations/0113-create-storage-move";
import * as addPickedUpTaskUpdatedAt from "@repo/db/sqlite/migrations/0114-add-picked-up-task-updated-at";
import * as countPickedUpTasksAsTurned from "@repo/db/sqlite/migrations/0115-count-picked-up-tasks-as-turned";
import * as countPendingRemovalWait from "@repo/db/sqlite/migrations/0116-count-pending-removal-wait";
import * as createStorageMoveProof from "@repo/db/sqlite/migrations/0117-create-storage-move-proof";
import * as createConversationMaskedPlaces from "@repo/db/sqlite/migrations/0118-create-conversation-masked-places";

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
  "0061-create-flow-tables": createFlowTables,
  "0062-copy-flow-run-chains-and-sessions": copyFlowRunChainsAndSessions,
  "0063-replace-flow-run-chain-and-session": replaceFlowRunChainAndSession,
  "0064-add-member-directory-email": addMemberDirectoryEmail,
  "0065-version-flow-run": versionFlowRun,
  "0066-attach-attempts-to-their-step": attachAttemptsToTheirStep,
  "0067-create-flow-conversation": createFlowConversation,
  "0068-copy-flow-conversations-and-worktrees":
    copyFlowConversationsAndWorktrees,
  "0069-replace-flow-change-new-flow-and-worktree":
    replaceFlowChangeNewFlowAndWorktree,
  "0070-add-repo-disconnected-at": addRepoDisconnectedAt,
  "0071-create-sync-withdrawal": createSyncWithdrawal,
  "0072-add-worktree-detached-commit": addWorktreeDetachedCommit,
  "0073-create-notified-comment": createNotifiedComment,
  "0074-keep-comments-already-here-as-notified":
    keepCommentsAlreadyHereAsNotified,
  "0075-add-start-ref": addStartRef,
  "0076-add-worktree-launch-note": addWorktreeLaunchNote,
  "0077-create-run-code": createRunCode,
  "0078-create-returned-task": createReturnedTask,
  "0079-create-agent-account": createAgentAccount,
  "0080-create-automation": createAutomation,
  "0081-add-automation-occurrence-archived-at":
    addAutomationOccurrenceArchivedAt,
  "0082-create-automation-outbox": createAutomationOutbox,
  "0083-queue-automations": queueAutomations,
  "0084-create-tool-call": createToolCall,
  "0085-name-tool-caller": nameToolCaller,
  "0086-create-left-out-tool": createLeftOutTool,
  "0087-place-tool-call": placeToolCall,
  "0088-add-flow-conversation-kind": addFlowConversationKind,
  "0089-add-comment-written-with": addCommentWrittenWith,
  "0090-create-task-label": createTaskLabel,
  "0091-create-costs": createCosts,
  "0092-create-cost-gap": createCostGap,
  "0093-create-cost-conversation-file": createCostConversationFile,
  "0094-create-known-label-name": createKnownLabelName,
  "0095-create-label-and-cost-outboxes": createLabelAndCostOutboxes,
  "0096-queue-labels-and-costs": queueLabelsAndCosts,
  "0097-create-sync-unsent-write": createSyncUnsentWrite,
  "0098-add-sync-withdrawal-sent-at": addSyncWithdrawalSentAt,
  "0099-add-automation-agent": addAutomationAgent,
  "0100-create-notifier-tool": createNotifierTool,
  "0101-name-notified-events": nameNotifiedEvents,
  "0102-queue-automations-changed-signed-out": queueAutomationsChangedSignedOut,
  "0103-add-cost-exchange-resent-at": addCostExchangeResentAt,
  "0104-fill-cost-exchange-resent-at": fillCostExchangeResentAt,
  "0105-create-send-rules": createSendRules,
  "0106-create-sending-state": createSendingState,
  "0107-move-load-sharing": moveLoadSharing,
  "0108-create-storage-pending-removal": createStoragePendingRemoval,
  "0109-add-member-document-opening": addMemberDocumentOpening,
  "0110-count-member-documents-as-opened": countMemberDocumentsAsOpened,
  "0111-create-storage-measure": createStorageMeasure,
  "0112-create-conversation-side-upload": createConversationSideUpload,
  "0113-create-storage-move": createStorageMove,
  "0114-add-picked-up-task-updated-at": addPickedUpTaskUpdatedAt,
  "0115-count-picked-up-tasks-as-turned": countPickedUpTasksAsTurned,
  "0116-count-pending-removal-wait": countPendingRemovalWait,
  "0117-create-storage-move-proof": createStorageMoveProof,
  "0118-create-conversation-masked-places": createConversationMaskedPlaces,
};

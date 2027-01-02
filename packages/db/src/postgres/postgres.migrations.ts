import type { Migrations } from "@repo/db/migrator/database-migrator";
import * as createAuthTables from "@repo/db/postgres/migrations/0001-create-auth-tables";
import * as createLink from "@repo/db/postgres/migrations/0002-create-link";
import * as createServerSetting from "@repo/db/postgres/migrations/0003-create-server-setting";
import * as indexLinkForeignKeys from "@repo/db/postgres/migrations/0004-index-link-foreign-keys";
import * as createTask from "@repo/db/postgres/migrations/0005-create-task";
import * as addTaskState from "@repo/db/postgres/migrations/0006-add-task-state";
import * as checkTaskState from "@repo/db/postgres/migrations/0007-check-task-state";
import * as addTaskPinned from "@repo/db/postgres/migrations/0008-add-task-pinned";
import * as addTaskArchive from "@repo/db/postgres/migrations/0009-add-task-archive";
import * as widenTaskStateCheck from "@repo/db/postgres/migrations/0010-widen-task-state-check";
import * as createComment from "@repo/db/postgres/migrations/0011-create-comment";
import * as addTaskSyncSeq from "@repo/db/postgres/migrations/0012-add-task-sync-seq";
import * as createSyncJournal from "@repo/db/postgres/migrations/0013-create-sync-journal";
import * as createDocument from "@repo/db/postgres/migrations/0014-create-document";
import * as createConversationCopy from "@repo/db/postgres/migrations/0015-create-conversation-copy";
import * as addTaskRepoRemote from "@repo/db/postgres/migrations/0016-add-task-repo-remote";
import * as addSyncDirectorySeq from "@repo/db/postgres/migrations/0017-add-sync-directory-seq";
import * as createMemberLoadHour from "@repo/db/postgres/migrations/0018-create-member-load-hour";
import * as createSkillUse from "@repo/db/postgres/migrations/0019-create-skill-use";
import * as createFriction from "@repo/db/postgres/migrations/0020-create-friction";
import * as addSkillUseFlowSteps from "@repo/db/postgres/migrations/0021-add-skill-use-flow-steps";
import * as createStorage from "@repo/db/postgres/migrations/0022-create-storage";
import * as addConversationCopyPrunedChunks from "@repo/db/postgres/migrations/0023-add-conversation-copy-pruned-chunks";
import * as addPrunedThrough from "@repo/db/postgres/migrations/0024-add-pruned-through";
import * as createStorageAlert from "@repo/db/postgres/migrations/0025-create-storage-alert";
import * as createLoadSharing from "@repo/db/postgres/migrations/0026-create-load-sharing";
import * as createFlowStepStart from "@repo/db/postgres/migrations/0027-create-flow-step-start";
import * as createTaskActivity from "@repo/db/postgres/migrations/0028-create-task-activity";
import * as nameFlowStepStartAsSkillUse from "@repo/db/postgres/migrations/0029-name-flow-step-start-as-skill-use";
import * as addConversationCopyDeletion from "@repo/db/postgres/migrations/0030-add-conversation-copy-deletion";
import * as createAutomationCopy from "@repo/db/postgres/migrations/0031-create-automation-copy";
import * as addCommentWrittenWith from "@repo/db/postgres/migrations/0032-add-comment-written-with";
import * as createTaskLabels from "@repo/db/postgres/migrations/0033-create-task-labels";
import * as createCosts from "@repo/db/postgres/migrations/0034-create-costs";
import * as createSyncEpoch from "@repo/db/postgres/migrations/0035-create-sync-epoch";
import * as addFrictionAgent from "@repo/db/postgres/migrations/0036-add-friction-agent";
import * as addAutomationCopyAgent from "@repo/db/postgres/migrations/0037-add-automation-copy-agent";
import * as indexDocumentContentHash from "@repo/db/postgres/migrations/0038-index-document-content-hash";
import * as createSending from "@repo/db/postgres/migrations/0039-create-sending";
import * as createReplacedDocument from "@repo/db/postgres/migrations/0040-create-replaced-document";
import * as addStoragePolicyPending from "@repo/db/postgres/migrations/0041-add-storage-policy-pending";
import * as addConversationCopyMoved from "@repo/db/postgres/migrations/0042-add-conversation-copy-moved";
import * as addConversationSideFiles from "@repo/db/postgres/migrations/0043-add-conversation-side-files";
import * as forgetLiveReplacedDocuments from "@repo/db/postgres/migrations/0044-forget-live-replaced-documents";
import * as addTaskArchiveSeen from "@repo/db/postgres/migrations/0045-add-task-archive-seen";
import * as addSideFileReplaced from "@repo/db/postgres/migrations/0046-add-side-file-replaced";
import * as addConversationCopyErased from "@repo/db/postgres/migrations/0047-add-conversation-copy-erased";

export const postgresMigrations: Migrations = {
  "0001-create-auth-tables": createAuthTables,
  "0002-create-link": createLink,
  "0003-create-server-setting": createServerSetting,
  "0004-index-link-foreign-keys": indexLinkForeignKeys,
  "0005-create-task": createTask,
  "0006-add-task-state": addTaskState,
  "0007-check-task-state": checkTaskState,
  "0008-add-task-pinned": addTaskPinned,
  "0009-add-task-archive": addTaskArchive,
  "0010-widen-task-state-check": widenTaskStateCheck,
  "0011-create-comment": createComment,
  "0012-add-task-sync-seq": addTaskSyncSeq,
  "0013-create-sync-journal": createSyncJournal,
  "0014-create-document": createDocument,
  "0015-create-conversation-copy": createConversationCopy,
  "0016-add-task-repo-remote": addTaskRepoRemote,
  "0017-add-sync-directory-seq": addSyncDirectorySeq,
  "0018-create-member-load-hour": createMemberLoadHour,
  "0019-create-skill-use": createSkillUse,
  "0020-create-friction": createFriction,
  "0021-add-skill-use-flow-steps": addSkillUseFlowSteps,
  "0022-create-storage": createStorage,
  "0023-add-conversation-copy-pruned-chunks": addConversationCopyPrunedChunks,
  "0024-add-pruned-through": addPrunedThrough,
  "0025-create-storage-alert": createStorageAlert,
  "0026-create-load-sharing": createLoadSharing,
  "0027-create-flow-step-start": createFlowStepStart,
  "0028-create-task-activity": createTaskActivity,
  "0029-name-flow-step-start-as-skill-use": nameFlowStepStartAsSkillUse,
  "0030-add-conversation-copy-deletion": addConversationCopyDeletion,
  "0031-create-automation-copy": createAutomationCopy,
  "0032-add-comment-written-with": addCommentWrittenWith,
  "0033-create-task-labels": createTaskLabels,
  "0034-create-costs": createCosts,
  "0035-create-sync-epoch": createSyncEpoch,
  "0036-add-friction-agent": addFrictionAgent,
  "0037-add-automation-copy-agent": addAutomationCopyAgent,
  "0038-index-document-content-hash": indexDocumentContentHash,
  "0039-create-sending": createSending,
  "0040-create-replaced-document": createReplacedDocument,
  "0041-add-storage-policy-pending": addStoragePolicyPending,
  "0042-add-conversation-copy-moved": addConversationCopyMoved,
  "0043-add-conversation-side-files": addConversationSideFiles,
  "0044-forget-live-replaced-documents": forgetLiveReplacedDocuments,
  "0045-add-task-archive-seen": addTaskArchiveSeen,
  "0046-add-side-file-replaced": addSideFileReplaced,
  "0047-add-conversation-copy-erased": addConversationCopyErased,
};

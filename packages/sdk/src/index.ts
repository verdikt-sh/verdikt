import { agentAccountContract } from "./agent-account.contract.js";
import { agentProviderContract } from "./agent-provider.contract.js";
import { archiveContract } from "./archive.contract.js";
import { automationContract } from "./automation.contract.js";
import { checkpointContract } from "./checkpoint.contract.js";
import { commandInstallContract } from "./command-install.contract.js";
import { commandQuestionContract } from "./command-question.contract.js";
import { commentContract } from "./comment.contract.js";
import { costContract } from "./cost.contract.js";
import { deviceStorageContract } from "./device-storage.contract.js";
import { documentContract } from "./document.contract.js";
import { exportContract } from "./export.contract.js";
import { flowSecretContract } from "./flow-secret.contract.js";
import { flowContract } from "./flow.contract.js";
import { insightsContract } from "./insights.contract.js";
import { labelContract } from "./label.contract.js";
import { mcpServerContract } from "./mcp-server.contract.js";
import { notificationContract } from "./notification.contract.js";
import { openInContract } from "./open-in.contract.js";
import { preferenceContract } from "./preference.contract.js";
import { problemReportContract } from "./problem-report.contract.js";
import { releaseContract } from "./release.contract.js";
import { repoContract } from "./repo.contract.js";
import { scriptContract } from "./script.contract.js";
import { serverUpdateContract } from "./server-update.contract.js";
import { serverContract } from "./server.contract.js";
import { sessionContract } from "./session.contract.js";
import { skillContract } from "./skill.contract.js";
import { syncContract } from "./sync.contract.js";
import { systemContract } from "./system.contract.js";
import { taskPanelContract } from "./task-panel.contract.js";
import { taskContract } from "./task.contract.js";
import { teamContract } from "./team.contract.js";
export type {
  CommandQuestion,
  CommandQuestionOwner,
  CommandQuestionShown,
} from "./command-question.contract.js";
export type * from "./team.contract.js";
import { terminalContract } from "./terminal.contract.js";
import { toolContract } from "./tool.contract.js";
import { variantContract } from "./variant.contract.js";

export const hostContract = {
  system: systemContract,
  release: releaseContract,
  terminal: terminalContract,
  task: taskContract,
  session: sessionContract,
  repo: repoContract,
  sync: syncContract,
  preference: preferenceContract,
  openIn: openInContract,
  agentProvider: agentProviderContract,
  server: serverContract,
  serverUpdate: serverUpdateContract,
  script: scriptContract,
  document: documentContract,
  skill: skillContract,
  flow: flowContract,
  flowSecret: flowSecretContract,
  mcpServer: mcpServerContract,
  comment: commentContract,
  export: exportContract,
  insights: insightsContract,
  deviceStorage: deviceStorageContract,
  label: labelContract,
  cost: costContract,
  team: teamContract,
  notification: notificationContract,
  taskPanel: taskPanelContract,
  problemReport: problemReportContract,
  variant: variantContract,
  checkpoint: checkpointContract,
  commandQuestion: commandQuestionContract,
  commandInstall: commandInstallContract,
  tool: toolContract,
  agentAccount: agentAccountContract,
  archive: archiveContract,
  automation: automationContract,
};

export type HostContract = typeof hostContract;

export {
  newerReleaseSchema,
  publishedReleaseSchema,
  releaseCheckSchema,
  releaseContract,
  type BreakingChanges,
  type NewerRelease,
  type PublishedRelease,
  type ReleaseCheck,
} from "./release.contract.js";

export {
  hostInfoSchema,
  releaseChannelSchema,
  systemContract,
  type HostInfo,
  type ReleaseChannel,
} from "./system.contract.js";

export {
  attachTerminalInputSchema,
  closeTerminalInputSchema,
  foregroundCommandsInputSchema,
  foregroundCommandsSchema,
  openTerminalInputSchema,
  resizeTerminalInputSchema,
  terminalDoneSchema,
  terminalContract,
  terminalProgramSchema,
  terminalSizeSchema,
  type AttachTerminalInput,
  type CloseTerminalInput,
  type ForegroundCommands,
  type ForegroundCommandsInput,
  type OpenTerminalInput,
  type ResizeTerminalInput,
  type TerminalDone,
  type TerminalProgram,
  type TerminalSize,
} from "./terminal.contract.js";

export {
  archiveOutcomeSchema,
  archiveTaskInputSchema,
  archivedListSchema,
  archivedSessionSchema,
  archivedTaskSchema,
  createTaskInputSchema,
  createdTaskSchema,
  moveTaskInputSchema,
  moveTaskToOrganisationInputSchema,
  moveTaskToPersonalInputSchema,
  moveToPersonalFactsSchema,
  pinTaskInputSchema,
  renameTaskInputSchema,
  restoreFailureCauseSchema,
  restoreOutcomeSchema,
  restoreRunSchema,
  restoreRunSnapshotSchema,
  restoreStepSchema,
  restoreTaskInputSchema,
  restoreWorktreeInputSchema,
  restoredTaskSchema,
  retryWorktreeInputSchema,
  taskContract,
  taskDoneSchema,
  taskListSchema,
  taskSchema,
  taskRunningChangesSchema,
  taskRunningSchema,
  taskStateSchema,
  taskUncommittedSchema,
  turnTaskInputSchema,
  uncommittedFileSchema,
  uncommittedSchema,
  unpinTaskInputSchema,
  watchRestoreInputSchema,
  worktreeFailureSchema,
  worktreePresenceSchema,
  worktreeSchema,
  worktreeStatusSchema,
  type ArchiveOutcome,
  type ArchiveTaskInput,
  type ArchivedList,
  type ArchivedSession,
  type ArchivedTask,
  type CreateTaskInput,
  type CreatedTask,
  type MoveTaskInput,
  type MoveTaskToOrganisationInput,
  type MoveTaskToPersonalInput,
  type MoveToPersonalFacts,
  type PinTaskInput,
  type RenameTaskInput,
  type RestoreFailureCause,
  type RestoreOutcome,
  type RestoreRun,
  type RestoreRunSnapshot,
  type RestoreStep,
  type RestoreTaskInput,
  type RestoreWorktreeInput,
  type RestoredTask,
  type RetryWorktreeInput,
  type Task,
  type TaskDone,
  type TaskList,
  type TaskRunning,
  type TaskRunningChanges,
  type TaskState,
  type TaskUncommitted,
  type TurnTaskInput,
  type Uncommitted,
  type UncommittedFile,
  type UnpinTaskInput,
  type WatchRestoreInput,
  type Worktree,
  type WorktreeFailure,
  type WorktreePresence,
  type WorktreeStatus,
} from "./task.contract.js";

export {
  agentInstructionSchema,
  archiveSessionInputSchema,
  createSessionInputSchema,
  markSessionUnreadInputSchema,
  renameSessionInputSchema,
  sessionChoicesSchema,
  sessionContract,
  sessionCreatedSchema,
  sessionDoneSchema,
  sessionPromptSchema,
  sessionSchema,
  sessionScreenInputSchema,
  sessionScreenSchema,
  sessionStateSchema,
  sessionStatusChangeSchema,
  sessionStatusChangesSchema,
  sessionStatusSchema,
  sessionTitleChangeSchema,
  turnSessionInputSchema,
  viewSessionInputSchema,
  type AgentInstruction,
  type ArchiveSessionInput,
  type CreateSessionInput,
  type MarkSessionUnreadInput,
  type RenameSessionInput,
  type RestoreSessionInput,
  type Session,
  type SessionChoices,
  type SessionCreated,
  type SessionDone,
  type SessionScreen,
  type SessionScreenInput,
  type SessionState,
  type SessionStatus,
  type SessionStatusChange,
  type SessionStatusChanges,
  type SessionTitleChange,
  type TurnSessionInput,
  type ViewSessionInput,
} from "./session.contract.js";

export {
  addedRepoSchema,
  repoContract,
  repoListSchema,
  repoSchema,
  type AddedRepo,
  type BranchList,
  type Repo,
  type RepoBranch,
  type RepoList,
  type StartBranch,
} from "./repo.contract.js";

export * from "./sync.contract.js";

export type * from "./preference.contract.js";
export {
  deviceKindSchema,
  effortSchema,
  firstLaunchSchema,
  keepRuleNameSchema,
  modelSchema,
  permissionModeSchema,
  preferenceContract,
  preferenceDoneSchema,
  preferencesSchema,
  reportWriterSchema,
  setPreferenceInputSchema,
  storageChoicesChangeSchema,
  themeModeSchema,
} from "./preference.contract.js";

export {
  customCommandItemSchema,
  openInAppItemSchema,
  openInAppKindSchema,
  openFileInputSchema,
  openFileResultSchema,
  openInContract,
  openInDoneSchema,
  openInItemSchema,
  openInListSchema,
  openInOpenedSchema,
  openTaskInputSchema,
  openWithSchema,
  saveOpenInInputSchema,
  type CustomCommandItem,
  type OpenFileInput,
  type OpenWith,
  type OpenFileResult,
  type OpenInAppItem,
  type OpenInAppKind,
  type OpenInDone,
  type OpenInItem,
  type OpenInList,
  type OpenInOpened,
  type OpenTaskInput,
  type SaveOpenInInput,
} from "./open-in.contract.js";

export {
  agentListSchema,
  agentModelsInputSchema,
  agentModelsSchema,
  agentProviderContract,
  agentSchema,
  findAgentInputSchema,
  foundAgentSchema,
  type Agent,
  agentCapabilitySchema,
  agentInstallationSchema,
  agentModelSchema,
  agentPermissionModeSchema,
  type MissingAgent,
  type AgentCapability,
  type AgentInstallation,
  type AgentList,
  type AgentModel,
  type AgentModels,
  type AgentModelsInput,
  type AgentSignIn,
  type FindAgentInput,
  type FoundAgent,
} from "./agent-provider.contract.js";

export {
  acceptAccessLinkInputSchema,
  accessLinkPasswordSchema,
  accountEmailSchema,
  accessLinkSchema,
  connectServerInputSchema,
  deviceListSchema,
  deviceSchema,
  devicesSignedOutSchema,
  issuedAccessLinkSchema,
  memberInputSchema,
  memberListSchema,
  memberNameSchema,
  memberSchema,
  openAccessLinkInputSchema,
  openedAccessLinkSchema,
  pendingAccessLinkSchema,
  serverConnectionSchema,
  serverContract,
  serverDoneSchema,
  serverIncompatibilitySchema,
  serverLinkSchema,
  serverRoleSchema,
  serverSchema,
  renameAccountInputSchema,
  revokeAccessLinkInputSchema,
  signOutDeviceInputSchema,
  organisationIdSchema,
  organisationInputSchema,
  sendKindSchema,
  sendRuleSchema,
  serverConnectedSchema,
  type OrganisationInput,
  type ServerConnected,
  type AcceptAccessLinkInput,
  type AccessLink,
  type ConnectServerInput,
  type Device,
  type DeviceList,
  type DevicesSignedOut,
  type IssuedAccessLink,
  type Member,
  type MemberInput,
  type MemberList,
  type OpenAccessLinkInput,
  type OpenedAccessLink,
  type PendingAccessLink,
  type RenameAccountInput,
  type RevokeAccessLinkInput,
  type SendKind,
  type SendRule,
  type Server,
  type ServerConnection,
  type ServerDone,
  type ServerIncompatibility,
  type ServerLink,
  type ServerRole,
  type SignedOutOrganisations,
  type SignOutDeviceInput,
} from "./server.contract.js";

export {
  scriptContract,
  scriptFailureSchema,
  scriptInputSchema,
  scriptLogLineSchema,
  scriptNameSchema,
  scriptRunChangeSchema,
  scriptRunEndSchema,
  scriptRunSchema,
  scriptRunStateSchema,
  scriptRunStatusSchema,
  trustQuestionSchema,
  trustScriptInputSchema,
  watchScriptRunInputSchema,
  type ScriptFailure,
  type ScriptInput,
  type ScriptLogLine,
  type ScriptName,
  type ScriptRun,
  type ScriptRunChange,
  type ScriptRunEnd,
  type ScriptRunState,
  type ScriptRunStatus,
  type TrustQuestion,
  type TrustScriptInput,
  type WatchScriptRunInput,
  revokeTrustInputSchema,
  scriptDiffLineSchema,
  scriptDiffSchema,
  scriptDoneSchema,
  trustedRepoSchema,
  trustedRepoScriptSchema,
  trustedReposSchema,
  type RevokeTrustInput,
  type ScriptDiff,
  type ScriptDiffLine,
  type ScriptDone,
  type TrustedRepo,
  type TrustedRepoScript,
  type TrustedRepos,
} from "./script.contract.js";

export * from "./document.contract.js";

export * from "./export.contract.js";

export * from "./comment.contract.js";

export * from "./problem-report.contract.js";

export type * from "./automation.contract.js";
export type * from "./flow-secret.contract.js";
export type * from "./flow.contract.js";

export type * from "./flow-local.js";
export type * from "./flow-step.js";
export type * from "./flow-run-step.js";
export type * from "./device-storage.contract.js";
export { freeUpGroupSchema } from "./device-storage.contract.js";
export type * from "./insights-policies.js";
export type * from "./insights.contract.js";
export { insightsPrunableKindSchema } from "./insights.contract.js";
export type * from "./server-update.contract.js";
export type * from "./label.contract.js";
export type * from "./cost.contract.js";
export type * from "./mcp-server.contract.js";
export type * from "./script.contract.js";
export type * from "./skill.contract.js";
export type * from "./tool.contract.js";

export {
  activityFlowSchema,
  boardChangeSchema,
  boardMemberSchema,
  boardSchema,
  cardSchema,
  memberDocumentPathInputSchema,
  memberDocumentPathSchema,
  memberDocumentSchema,
  memberTaskInputSchema,
  memberTaskSchema,
  memberTaskViewSchema,
  pickUpInputSchema,
  putDownInputSchema,
  pickUpRepoInputSchema,
  pickUpRepoSchema,
  readMemberDocumentInputSchema,
  taskActivitySchema,
  teamContract,
  watchBoardInputSchema,
  watchMemberTaskInputSchema,
} from "./team.contract.js";
export type { TaskPanelDone, TaskPanelList } from "./task-panel.contract.js";
export * from "./command-install.contract.js";

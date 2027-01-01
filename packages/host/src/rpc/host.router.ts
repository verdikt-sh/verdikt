import type { CommandBus, QueryBus } from "@nestjs/cqrs";
import { implement } from "@orpc/server";
import type { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import type { ArchiveService } from "@repo/core/modules/archive/archive.service";
import type { AutomationService } from "@repo/core/modules/automation/automation.service";
import type { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import type { CostService } from "@repo/core/modules/cost/cost.service";
import type { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import type { DocumentService } from "@repo/core/modules/document/document.service";
import type { FlowService } from "@repo/core/modules/flow/flow.service";
import type { InsightsService } from "@repo/core/modules/insights/insights.service";
import type { LabelService } from "@repo/core/modules/label/label.service";
import type { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import type { ScriptService } from "@repo/core/modules/script/script.service";
import type { SessionService } from "@repo/core/modules/session/session.service";
import type { SyncService } from "@repo/core/modules/sync/sync.service";
import type { TeamService } from "@repo/core/modules/team/team.service";
import type { ToolService } from "@repo/core/modules/tool/tool.service";
import type { CallingActor } from "@repo/host/command/actor";
import type { CommandQuestionFeed } from "@repo/host/command/command-question-feed";
import type { CommandWrites } from "@repo/host/command/command-writes";
import { agentAccountRouter } from "@repo/host/rpc/agent-account.router";
import { agentProviderRouter } from "@repo/host/rpc/agent-provider.router";
import { archiveRouter } from "@repo/host/rpc/archive.router";
import { automationRouter } from "@repo/host/rpc/automation.router";
import { checkpointRouter } from "@repo/host/rpc/checkpoint.router";
import { commandInstallRouter } from "@repo/host/rpc/command-install.router";
import { commandQuestionRouter } from "@repo/host/rpc/command-question.router";
import { costRouter } from "@repo/host/rpc/cost.router";
import { deviceStorageRouter } from "@repo/host/rpc/device-storage.router";
import { documentRouter } from "@repo/host/rpc/document.router";
import { exportRouter } from "@repo/host/rpc/export.router";
import { flowSecretRouter } from "@repo/host/rpc/flow-secret.router";
import { flowRouter } from "@repo/host/rpc/flow.router";
import { insightsRouter } from "@repo/host/rpc/insights.router";
import { labelRouter } from "@repo/host/rpc/label.router";
import {
  toCommentAuthor,
  toCommentThread,
  toCommentThreadList,
  toCommentReadDone,
  toCountOpenCommentThreadsQuery,
  toListUnreadCommentsQuery,
  toMarkCommentsReadCommand,
  toMarkCommentThreadReadCommand,
  toMarkCommentUnreadCommand,
  toUnreadComments,
  toCreateCommentThreadCommand,
  toDeleteCommentCommand,
  toDeletedComment,
  toEditCommentCommand,
  toGetCommentAuthorQuery,
  toListCommentThreadsQuery,
  toListTaskCommentThreadsQuery,
  toOpenCommentCounts,
  toReopenCommentThreadCommand,
  toReplyToCommentThreadCommand,
  toResolveCommentThreadCommand,
} from "@repo/host/rpc/mappers/comment.mapper";
import {
  toCheckReleasesNowQuery,
  toFindNewerReleaseQuery,
  toNewerRelease,
  toReleaseCheck,
} from "@repo/host/rpc/mappers/release.mapper";
import {
  toAcceptAccessLinkCommand,
  toCheckServerCommand,
  toConnectServerCommand,
  toCreateInvitationLinkCommand,
  toCreateResetLinkCommand,
  toDeviceList,
  toDevicesSignedOut,
  toDismissAccessLinkCommand,
  toRenameAccountCommand,
  toGetAccessLinkQuery,
  toGetServerQuery,
  toIssuedAccessLink,
  toListDevicesQuery,
  toListSignedOutOrganisationsQuery,
  toSignedOutOrganisations,
  toListMembersQuery,
  toMemberList,
  toOpenAccessLinkCommand,
  toOpenedAccessLink,
  toPendingAccessLink,
  toRemoveMemberCommand,
  toResetMemberPasswordCommand,
  toRevokeAccessLinkCommand,
  toServer,
  toServerConnected,
  toServerDone,
  toSignOutDeviceCommand,
} from "@repo/host/rpc/mappers/server.mapper";
import {
  toGetHostInfoQuery,
  toHostInfo,
} from "@repo/host/rpc/mappers/system.mapper";
import {
  toArchived,
  toArchiveOutcome,
  toArchiveTaskCommand,
  toAwaitArchiveQuery,
  toChangeFlowCommand,
  toFlowConversationTask,
  toNewFlowCommand,
  toCreateTaskCommand,
  toListArchivedQuery,
  toListTasksQuery,
  toListUncommittedQuery,
  toMoveTaskCommand,
  toPinTaskCommand,
  toRenameTaskCommand,
  toCreatedTask,
  toTaskDone,
  toTaskList,
  toTaskUncommitted,
  toTurnTaskCommand,
  toRetryWorktreeCommand,
  toUnpinTaskCommand,
  toWriteToolCommand,
} from "@repo/host/rpc/mappers/task.mapper";
import {
  toAttachTerminalCommand,
  toCloseTerminalCommand,
  toForegroundCommands,
  toListForegroundCommandsQuery,
  toOpenTerminalCommand,
  toResizeTerminalCommand,
  toTerminalDone,
} from "@repo/host/rpc/mappers/terminal.mapper";
import { mcpServerRouter } from "@repo/host/rpc/mcp-server.router";
import { notificationRouter } from "@repo/host/rpc/notification.router";
import { openInRouter } from "@repo/host/rpc/open-in.router";
import { preferenceRouter } from "@repo/host/rpc/preference.router";
import { problemReportRouter } from "@repo/host/rpc/problem-report.router";
import { repoRouter } from "@repo/host/rpc/repo.router";
import { scriptRouter } from "@repo/host/rpc/script.router";
import { serverUpdateRouter } from "@repo/host/rpc/server-update.router";
import { sessionRouter } from "@repo/host/rpc/session.router";
import { skillRouter } from "@repo/host/rpc/skill.router";
import { syncRouter } from "@repo/host/rpc/sync.router";
import { taskMoveRouter } from "@repo/host/rpc/task-move.router";
import { taskPanelRouter } from "@repo/host/rpc/task-panel.router";
import { taskRestoreRouter } from "@repo/host/rpc/task-restore.router";
import { teamRouter } from "@repo/host/rpc/team.router";
import { toolRouter } from "@repo/host/rpc/tool.router";
import { variantRouter } from "@repo/host/rpc/variant.router";
import { hostContract } from "@repo/sdk";

export type HostServices = {
  queryBus: QueryBus;
  commandBus: CommandBus;
  scripts: ScriptService;
  sessions: SessionService;
  commandQuestions: CommandQuestionService;
  commandWrites: CommandWrites;
  questionFeed: CommandQuestionFeed;
  documents: DocumentService;
  archives: ArchiveService;
  sync: SyncService;
  insights: InsightsService;
  deviceStorage: DeviceStorageService;
  labels: LabelService;
  costs: CostService;
  team: TeamService;
  flows: FlowService;
  tools: ToolService;
  problemReports: ProblemReportService;
  agentAccounts: AgentAccountService;
  automations: AutomationService;
};

export type HostContext = HostServices & { actor: CallingActor };

const os = implement(hostContract).$context<HostContext>();

export const hostRouter = os.router({
  system: {
    info: os.system.info.handler(async ({ context }) =>
      toHostInfo(await context.queryBus.execute(toGetHostInfoQuery())),
    ),
    watchCommandWrites: os.system.watchCommandWrites.handler(
      ({ context, signal }) => context.commandWrites.watch({ signal }),
    ),
  },
  release: {
    newer: os.release.newer.handler(async ({ context }) =>
      toNewerRelease(await context.queryBus.execute(toFindNewerReleaseQuery())),
    ),
    checkNow: os.release.checkNow.handler(async ({ context }) =>
      toReleaseCheck(await context.queryBus.execute(toCheckReleasesNowQuery())),
    ),
  },
  terminal: {
    open: os.terminal.open.handler(async ({ context, input }) =>
      toTerminalDone(
        await context.commandBus.execute(toOpenTerminalCommand(input)),
      ),
    ),
    resize: os.terminal.resize.handler(async ({ context, input }) =>
      toTerminalDone(
        await context.commandBus.execute(toResizeTerminalCommand(input)),
      ),
    ),
    attach: os.terminal.attach.handler(async ({ context, input }) =>
      toTerminalDone(
        await context.commandBus.execute(toAttachTerminalCommand(input)),
      ),
    ),
    close: os.terminal.close.handler(async ({ context, input }) =>
      toTerminalDone(
        await context.commandBus.execute(toCloseTerminalCommand(input)),
      ),
    ),
    foregroundCommands: os.terminal.foregroundCommands.handler(
      async ({ context, input }) =>
        toForegroundCommands(
          await context.queryBus.execute(toListForegroundCommandsQuery(input)),
        ),
    ),
  },
  task: {
    list: os.task.list.handler(async ({ context }) =>
      toTaskList(await context.queryBus.execute(toListTasksQuery())),
    ),
    archived: os.task.archived.handler(async ({ context }) =>
      toArchived(await context.queryBus.execute(toListArchivedQuery())),
    ),
    move: os.task.move.handler(async ({ context, input }) =>
      toTaskDone(await context.commandBus.execute(toMoveTaskCommand(input))),
    ),
    create: os.task.create.handler(async ({ context, input }) =>
      toCreatedTask(
        await context.commandBus.execute(toCreateTaskCommand(input)),
      ),
    ),
    changeFlow: os.task.changeFlow.handler(async ({ context, input }) =>
      toFlowConversationTask(
        await context.commandBus.execute(toChangeFlowCommand(input)),
      ),
    ),
    newFlow: os.task.newFlow.handler(async ({ context, input }) =>
      toFlowConversationTask(
        await context.commandBus.execute(toNewFlowCommand(input)),
      ),
    ),
    writeTool: os.task.writeTool.handler(async ({ context, input }) =>
      toCreatedTask(
        await context.commandBus.execute(toWriteToolCommand(input)),
      ),
    ),
    rename: os.task.rename.handler(async ({ context, input }) =>
      toTaskDone(await context.commandBus.execute(toRenameTaskCommand(input))),
    ),
    turn: os.task.turn.handler(async ({ context, input }) =>
      toTaskDone(await context.commandBus.execute(toTurnTaskCommand(input))),
    ),
    pin: os.task.pin.handler(async ({ context, input }) =>
      toTaskDone(await context.commandBus.execute(toPinTaskCommand(input))),
    ),
    unpin: os.task.unpin.handler(async ({ context, input }) =>
      toTaskDone(await context.commandBus.execute(toUnpinTaskCommand(input))),
    ),
    retryWorktree: os.task.retryWorktree.handler(async ({ context, input }) =>
      toTaskDone(
        await context.commandBus.execute(toRetryWorktreeCommand(input)),
      ),
    ),
    archive: os.task.archive.handler(async ({ context, input }) =>
      toTaskDone(await context.commandBus.execute(toArchiveTaskCommand(input))),
    ),
    archiveSettled: os.task.archiveSettled.handler(async ({ context, input }) =>
      toArchiveOutcome(
        await context.queryBus.execute(toAwaitArchiveQuery(input)),
      ),
    ),
    uncommitted: os.task.uncommitted.handler(async ({ context, input }) =>
      toTaskUncommitted(
        await context.queryBus.execute(toListUncommittedQuery(input)),
      ),
    ),
    watchRunning: os.task.watchRunning.handler(({ context, signal }) =>
      context.scripts.watchRunning({ signal }),
    ),
    ...taskMoveRouter,
    ...taskRestoreRouter,
  },
  session: sessionRouter,
  repo: repoRouter,
  sync: syncRouter,
  notification: notificationRouter,
  preference: preferenceRouter,
  openIn: openInRouter,
  agentProvider: agentProviderRouter,
  server: {
    get: os.server.get.handler(async ({ context }) =>
      toServer(await context.queryBus.execute(toGetServerQuery())),
    ),
    listSignedOut: os.server.listSignedOut.handler(async ({ context }) =>
      toSignedOutOrganisations(
        await context.queryBus.execute(toListSignedOutOrganisationsQuery()),
      ),
    ),
    connect: os.server.connect.handler(async ({ context, input }) =>
      toServerConnected(
        await context.commandBus.execute(toConnectServerCommand(input)),
      ),
    ),
    check: os.server.check.handler(async ({ context, input }) =>
      toServerDone(
        await context.commandBus.execute(toCheckServerCommand(input)),
      ),
    ),
    listDevices: os.server.listDevices.handler(async ({ context, input }) =>
      toDeviceList(await context.queryBus.execute(toListDevicesQuery(input))),
    ),
    signOutDevice: os.server.signOutDevice.handler(async ({ context, input }) =>
      toServerDone(
        await context.commandBus.execute(toSignOutDeviceCommand(input)),
      ),
    ),
    openAccessLink: os.server.openAccessLink.handler(
      async ({ context, input }) =>
        toOpenedAccessLink(
          await context.commandBus.execute(toOpenAccessLinkCommand(input)),
        ),
    ),
    getAccessLink: os.server.getAccessLink.handler(async ({ context }) =>
      toPendingAccessLink(
        await context.queryBus.execute(toGetAccessLinkQuery()),
      ),
    ),
    acceptAccessLink: os.server.acceptAccessLink.handler(
      async ({ context, input }) =>
        toServerConnected(
          await context.commandBus.execute(toAcceptAccessLinkCommand(input)),
        ),
    ),
    dismissAccessLink: os.server.dismissAccessLink.handler(
      async ({ context }) =>
        toServerDone(
          await context.commandBus.execute(toDismissAccessLinkCommand()),
        ),
    ),
    renameAccount: os.server.renameAccount.handler(async ({ context, input }) =>
      toServerDone(
        await context.commandBus.execute(toRenameAccountCommand(input)),
      ),
    ),
    listMembers: os.server.listMembers.handler(async ({ context, input }) =>
      toMemberList(await context.queryBus.execute(toListMembersQuery(input))),
    ),
    removeMember: os.server.removeMember.handler(async ({ context, input }) =>
      toDevicesSignedOut(
        await context.commandBus.execute(toRemoveMemberCommand(input)),
      ),
    ),
    resetMemberPassword: os.server.resetMemberPassword.handler(
      async ({ context, input }) =>
        toDevicesSignedOut(
          await context.commandBus.execute(toResetMemberPasswordCommand(input)),
        ),
    ),
    createInvitationLink: os.server.createInvitationLink.handler(
      async ({ context, input }) =>
        toIssuedAccessLink(
          await context.commandBus.execute(
            toCreateInvitationLinkCommand(input),
          ),
        ),
    ),
    createResetLink: os.server.createResetLink.handler(
      async ({ context, input }) =>
        toIssuedAccessLink(
          await context.commandBus.execute(toCreateResetLinkCommand(input)),
        ),
    ),
    revokeAccessLink: os.server.revokeAccessLink.handler(
      async ({ context, input }) =>
        toServerDone(
          await context.commandBus.execute(toRevokeAccessLinkCommand(input)),
        ),
    ),
  },
  script: scriptRouter,
  document: documentRouter,
  skill: skillRouter,
  tool: toolRouter,
  comment: {
    author: os.comment.author.handler(async ({ context }) =>
      toCommentAuthor(
        await context.queryBus.execute(toGetCommentAuthorQuery()),
      ),
    ),
    listThreads: os.comment.listThreads.handler(async ({ context, input }) =>
      toCommentThreadList(
        await context.queryBus.execute(toListCommentThreadsQuery(input)),
      ),
    ),
    listTaskThreads: os.comment.listTaskThreads.handler(
      async ({ context, input }) =>
        toCommentThreadList(
          await context.queryBus.execute(toListTaskCommentThreadsQuery(input)),
        ),
    ),
    createThread: os.comment.createThread.handler(async ({ context, input }) =>
      toCommentThread(
        await context.commandBus.execute(
          toCreateCommentThreadCommand(input, context.actor),
        ),
      ),
    ),
    reply: os.comment.reply.handler(async ({ context, input }) =>
      toCommentThread(
        await context.commandBus.execute(
          toReplyToCommentThreadCommand(input, context.actor),
        ),
      ),
    ),
    edit: os.comment.edit.handler(async ({ context, input }) =>
      toCommentThread(
        await context.commandBus.execute(
          toEditCommentCommand(input, context.actor),
        ),
      ),
    ),
    delete: os.comment.delete.handler(async ({ context, input }) =>
      toDeletedComment(
        await context.commandBus.execute(toDeleteCommentCommand(input)),
      ),
    ),
    resolve: os.comment.resolve.handler(async ({ context, input }) =>
      toCommentThread(
        await context.commandBus.execute(toResolveCommentThreadCommand(input)),
      ),
    ),
    reopen: os.comment.reopen.handler(async ({ context, input }) =>
      toCommentThread(
        await context.commandBus.execute(toReopenCommentThreadCommand(input)),
      ),
    ),
    countOpen: os.comment.countOpen.handler(async ({ context, input }) =>
      toOpenCommentCounts(
        await context.queryBus.execute(toCountOpenCommentThreadsQuery(input)),
      ),
    ),
    listUnread: os.comment.listUnread.handler(async ({ context }) =>
      toUnreadComments(
        await context.queryBus.execute(toListUnreadCommentsQuery()),
      ),
    ),
    markRead: os.comment.markRead.handler(async ({ context, input }) =>
      toCommentReadDone(
        await context.commandBus.execute(toMarkCommentThreadReadCommand(input)),
      ),
    ),
    markUnread: os.comment.markUnread.handler(async ({ context, input }) =>
      toCommentReadDone(
        await context.commandBus.execute(toMarkCommentUnreadCommand(input)),
      ),
    ),
    markAllRead: os.comment.markAllRead.handler(async ({ context, input }) =>
      toCommentReadDone(
        await context.commandBus.execute(toMarkCommentsReadCommand(input)),
      ),
    ),
  },
  export: exportRouter,
  insights: insightsRouter,
  deviceStorage: deviceStorageRouter,
  serverUpdate: serverUpdateRouter,
  label: labelRouter,
  cost: costRouter,
  flow: flowRouter,
  flowSecret: flowSecretRouter,
  mcpServer: mcpServerRouter,
  team: teamRouter,
  taskPanel: taskPanelRouter,
  variant: variantRouter,
  archive: archiveRouter,
  checkpoint: checkpointRouter,
  automation: automationRouter,
  problemReport: problemReportRouter,
  commandQuestion: commandQuestionRouter,
  commandInstall: commandInstallRouter,
  agentAccount: agentAccountRouter,
});

export type HostRouter = typeof hostRouter;

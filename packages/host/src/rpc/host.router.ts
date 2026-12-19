import type { CommandBus, QueryBus } from "@nestjs/cqrs";
import { implement } from "@orpc/server";
import type { ArchiveService } from "@repo/core/modules/archive/archive.service";
import type { DocumentService } from "@repo/core/modules/document/document.service";
import type { FlowService } from "@repo/core/modules/flow/flow.service";
import type { InsightsService } from "@repo/core/modules/insights/insights.service";
import type { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import type { ScriptService } from "@repo/core/modules/script/script.service";
import type { SessionService } from "@repo/core/modules/session/session.service";
import type { SyncService } from "@repo/core/modules/sync/sync.service";
import type { TeamService } from "@repo/core/modules/team/team.service";
import { documentRouter } from "@repo/host/rpc/document.router";
import { exportRouter } from "@repo/host/rpc/export.router";
import { flowSecretRouter } from "@repo/host/rpc/flow-secret.router";
import { flowRouter } from "@repo/host/rpc/flow.router";
import { insightsRouter } from "@repo/host/rpc/insights.router";
import {
  toClaudeCode,
  toClaudeModels,
  toFindClaudeCodeQuery,
  toListClaudeModelsQuery,
} from "@repo/host/rpc/mappers/claude-code.mapper";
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
  toOpenCommentCounts,
  toReopenCommentThreadCommand,
  toReplyToCommentThreadCommand,
  toResolveCommentThreadCommand,
} from "@repo/host/rpc/mappers/comment.mapper";
import {
  toListOpenInQuery,
  toOpenFileCommand,
  toOpenFileResult,
  toOpenInDone,
  toOpenInList,
  toOpenInOpened,
  toOpenTaskCommand,
  toSaveOpenInCommand,
} from "@repo/host/rpc/mappers/open-in.mapper";
import {
  toCheckReleasesNowQuery,
  toFindNewerReleaseQuery,
  toNewerRelease,
  toReleaseCheck,
} from "@repo/host/rpc/mappers/release.mapper";
import {
  toAddedRepo,
  toAddRepoCommand,
  toListReposQuery,
  toRepoList,
} from "@repo/host/rpc/mappers/repo.mapper";
import {
  toDeclineScriptCommand,
  toGetScriptRunQuery,
  toRunScriptCommand,
  toScriptRun,
  toTrustScriptCommand,
  toListTrustedReposQuery,
  toRevokeTrustCommand,
  toTrustedRepos,
  toScriptDone,
  toGetStepScriptRunQuery,
  toStepScriptRun,
} from "@repo/host/rpc/mappers/script.mapper";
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
  toCreateTaskCommand,
  toListArchivedQuery,
  toListTasksQuery,
  toListUncommittedQuery,
  toMoveTaskCommand,
  toMoveTaskToOrganisationCommand,
  toPinTaskCommand,
  toRenameTaskCommand,
  toCreatedTask,
  toTaskDone,
  toTaskList,
  toTaskUncommitted,
  toTurnTaskCommand,
  toUnpinTaskCommand,
} from "@repo/host/rpc/mappers/task.mapper";
import {
  toAttachTerminalCommand,
  toCloseTerminalCommand,
  toOpenTerminalCommand,
  toResizeTerminalCommand,
  toTerminalDone,
} from "@repo/host/rpc/mappers/terminal.mapper";
import { notificationRouter } from "@repo/host/rpc/notification.router";
import { organisationPluginRouter } from "@repo/host/rpc/organisation-plugin.router";
import { preferenceRouter } from "@repo/host/rpc/preference.router";
import { problemReportRouter } from "@repo/host/rpc/problem-report.router";
import { sessionRouter } from "@repo/host/rpc/session.router";
import { skillRouter } from "@repo/host/rpc/skill.router";
import { syncRouter } from "@repo/host/rpc/sync.router";
import { taskPanelRouter } from "@repo/host/rpc/task-panel.router";
import { taskRestoreRouter } from "@repo/host/rpc/task-restore.router";
import { teamRouter } from "@repo/host/rpc/team.router";
import { hostContract } from "@repo/sdk";

export type HostContext = {
  queryBus: QueryBus;
  commandBus: CommandBus;
  scripts: ScriptService;
  sessions: SessionService;
  documents: DocumentService;
  archives: ArchiveService;
  sync: SyncService;
  insights: InsightsService;
  team: TeamService;
  flows: FlowService;
  problemReports: ProblemReportService;
};

const os = implement(hostContract).$context<HostContext>();

export const hostRouter = os.router({
  system: {
    info: os.system.info.handler(async ({ context }) =>
      toHostInfo(await context.queryBus.execute(toGetHostInfoQuery())),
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
    moveToOrganisation: os.task.moveToOrganisation.handler(
      async ({ context, input }) =>
        toTaskDone(
          await context.commandBus.execute(
            toMoveTaskToOrganisationCommand(input),
          ),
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
    ...taskRestoreRouter,
  },
  session: sessionRouter,
  repo: {
    list: os.repo.list.handler(async ({ context }) =>
      toRepoList(await context.queryBus.execute(toListReposQuery())),
    ),
    add: os.repo.add.handler(async ({ context }) =>
      toAddedRepo(await context.commandBus.execute(toAddRepoCommand())),
    ),
  },
  sync: syncRouter,
  notification: notificationRouter,
  preference: preferenceRouter,
  openIn: {
    list: os.openIn.list.handler(async ({ context }) =>
      toOpenInList(await context.queryBus.execute(toListOpenInQuery())),
    ),
    save: os.openIn.save.handler(async ({ context, input }) =>
      toOpenInDone(
        await context.commandBus.execute(toSaveOpenInCommand(input)),
      ),
    ),
    openTask: os.openIn.openTask.handler(async ({ context, input }) =>
      toOpenInOpened(
        await context.commandBus.execute(toOpenTaskCommand(input)),
      ),
    ),
    openFile: os.openIn.openFile.handler(async ({ context, input }) =>
      toOpenFileResult(
        await context.commandBus.execute(toOpenFileCommand(input)),
      ),
    ),
  },
  claudeCode: {
    find: os.claudeCode.find.handler(async ({ context }) =>
      toClaudeCode(await context.queryBus.execute(toFindClaudeCodeQuery())),
    ),
    models: os.claudeCode.models.handler(async ({ context, input }) =>
      toClaudeModels(
        await context.queryBus.execute(toListClaudeModelsQuery(input)),
      ),
    ),
  },
  server: {
    get: os.server.get.handler(async ({ context }) =>
      toServer(await context.queryBus.execute(toGetServerQuery())),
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
  script: {
    get: os.script.get.handler(async ({ context, input }) =>
      toScriptRun(await context.queryBus.execute(toGetScriptRunQuery(input))),
    ),
    watchRun: os.script.watchRun.handler(({ context, input }) =>
      context.scripts.watchRun(input),
    ),
    run: os.script.run.handler(async ({ context, input }) =>
      toScriptRun(await context.commandBus.execute(toRunScriptCommand(input))),
    ),
    trust: os.script.trust.handler(async ({ context, input }) =>
      toScriptRun(
        await context.commandBus.execute(toTrustScriptCommand(input)),
      ),
    ),
    decline: os.script.decline.handler(async ({ context, input }) =>
      toScriptRun(
        await context.commandBus.execute(toDeclineScriptCommand(input)),
      ),
    ),
    trusted: os.script.trusted.handler(async ({ context }) =>
      toTrustedRepos(await context.queryBus.execute(toListTrustedReposQuery())),
    ),
    revoke: os.script.revoke.handler(async ({ context, input }) =>
      toScriptDone(
        await context.commandBus.execute(toRevokeTrustCommand(input)),
      ),
    ),
    step: os.script.step.handler(async ({ context, input }) =>
      toStepScriptRun(
        await context.queryBus.execute(toGetStepScriptRunQuery(input)),
      ),
    ),
    watchStep: os.script.watchStep.handler(({ context, input }) =>
      context.scripts.watchStep(input),
    ),
  },
  document: documentRouter,
  skill: skillRouter,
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
    createThread: os.comment.createThread.handler(async ({ context, input }) =>
      toCommentThread(
        await context.commandBus.execute(toCreateCommentThreadCommand(input)),
      ),
    ),
    reply: os.comment.reply.handler(async ({ context, input }) =>
      toCommentThread(
        await context.commandBus.execute(toReplyToCommentThreadCommand(input)),
      ),
    ),
    edit: os.comment.edit.handler(async ({ context, input }) =>
      toCommentThread(
        await context.commandBus.execute(toEditCommentCommand(input)),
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
  flow: flowRouter,
  flowSecret: flowSecretRouter,
  organisationPlugin: organisationPluginRouter,
  team: teamRouter,
  taskPanel: taskPanelRouter,
  problemReport: problemReportRouter,
});

export type HostRouter = typeof hostRouter;

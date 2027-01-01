import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAgentInstruction,
  toSessionAdditions,
  toAddSessionCommand,
  toArchiveSessionCommand,
  toGetAgentInstructionQuery,
  toGetSessionAdditionsQuery,
  toGetSessionScreenQuery,
  toAwaitSessionStartQuery,
  toInterruptSessionCommand,
  toMarkSessionReadCommand,
  toPressInSessionCommand,
  toSendToSessionCommand,
  toSessionStartOutcome,
  toStartSessionCommand,
  toMarkSessionUnreadCommand,
  toRenameSessionCommand,
  toRestoreSessionCommand,
  toSession,
  toSessionCreated,
  toSessionDone,
  toSessionScreen,
  toSessionScreenKept,
  toKeepSessionScreenCommand,
  toTurnSessionCommand,
  toViewSessionCommand,
} from "@repo/host/rpc/mappers/session.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const sessionRouter = {
  create: os.session.create.handler(async ({ context, input }) =>
    toSessionCreated(
      await context.commandBus.execute(toAddSessionCommand(input)),
    ),
  ),
  turn: os.session.turn.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toTurnSessionCommand(input)),
    ),
  ),
  rename: os.session.rename.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toRenameSessionCommand(input)),
    ),
  ),
  view: os.session.view.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toViewSessionCommand(input)),
    ),
  ),
  markUnread: os.session.markUnread.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toMarkSessionUnreadCommand(input)),
    ),
  ),
  markRead: os.session.markRead.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toMarkSessionReadCommand(input)),
    ),
  ),
  send: os.session.send.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toSendToSessionCommand(input)),
    ),
  ),
  interrupt: os.session.interrupt.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toInterruptSessionCommand(input)),
    ),
  ),
  press: os.session.press.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toPressInSessionCommand(input)),
    ),
  ),
  start: os.session.start.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toStartSessionCommand(input)),
    ),
  ),
  startSettled: os.session.startSettled.handler(async ({ context, input }) =>
    toSessionStartOutcome(
      await context.queryBus.execute(toAwaitSessionStartQuery(input)),
    ),
  ),
  archive: os.session.archive.handler(async ({ context, input }) =>
    toSessionDone(
      await context.commandBus.execute(toArchiveSessionCommand(input)),
    ),
  ),
  restore: os.session.restore.handler(async ({ context, input }) =>
    toSession(await context.commandBus.execute(toRestoreSessionCommand(input))),
  ),
  watchStatuses: os.session.watchStatuses.handler(({ context, signal }) =>
    context.sessions.watchStatuses({ signal }),
  ),
  watchTitles: os.session.watchTitles.handler(({ context, signal }) =>
    context.sessions.watchTitles({ signal }),
  ),
  agentInstruction: os.session.agentInstruction.handler(async ({ context }) =>
    toAgentInstruction(
      await context.queryBus.execute(toGetAgentInstructionQuery()),
    ),
  ),
  additions: os.session.additions.handler(async ({ context }) =>
    toSessionAdditions(
      await context.queryBus.execute(toGetSessionAdditionsQuery()),
    ),
  ),
  lastScreen: os.session.lastScreen.handler(async ({ context, input }) =>
    toSessionScreen(
      await context.queryBus.execute(toGetSessionScreenQuery(input)),
    ),
  ),
  keepScreen: os.session.keepScreen.handler(async ({ context, input }) =>
    toSessionScreenKept(
      await context.commandBus.execute(toKeepSessionScreenCommand(input)),
    ),
  ),
};

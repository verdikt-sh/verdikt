import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { conversationsRouter } from "~/rpc/conversations.router";
import { costsRouter } from "~/rpc/costs.router";
import { documentsRouter } from "~/rpc/documents.router";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import { flowStepStartsRouter } from "~/rpc/flow-step-starts.router";
import { frictionsRouter } from "~/rpc/frictions.router";
import { insightsRouter } from "~/rpc/insights.router";
import { loadRouter } from "~/rpc/load.router";
import {
  toAccount,
  toGetAccountQuery,
  toRenameMemberCommand,
  toRenamedMember,
} from "~/rpc/mappers/account.mapper";
import {
  toCompatibility,
  toGetCompatibilityQuery,
} from "~/rpc/mappers/compatibility.mapper";
import {
  toDevices,
  toListDevicesQuery,
  toSignOutDeviceCommand,
  toSignedOut,
} from "~/rpc/mappers/devices.mapper";
import { toGetDocumentSettingsQuery } from "~/rpc/mappers/documents.mapper";
import {
  toAcceptLinkCommand,
  toAcceptedLink,
  toCreateInvitationCommand,
  toCreateResetCommand,
  toInspectLinkQuery,
  toInspectedLink,
  toIssuedLink,
  toRevokeLinkCommand,
  toRevoked,
} from "~/rpc/mappers/links.mapper";
import {
  toDevicesSignedOut,
  toListMemberDirectoryQuery,
  toListMembersQuery,
  toMemberDirectory,
  toMembers,
  toRemoveMemberCommand,
  toResetPasswordCommand,
} from "~/rpc/mappers/members.mapper";
import { toGetSendRulesQuery } from "~/rpc/mappers/sending.mapper";
import {
  toPullChangesQuery,
  toPulled,
  toPushMutationsCommand,
  toPushed,
} from "~/rpc/mappers/sync.mapper";
import { rateLimitMiddleware } from "~/rpc/rate-limit.middleware";
import { sendingRouter } from "~/rpc/sending.router";
import { serverUpdateRouter } from "~/rpc/server-update.router";
import type { ServerContext } from "~/rpc/server.context";
import { skillUsesRouter } from "~/rpc/skill-uses.router";
import { storageRouter } from "~/rpc/storage.router";

const os = implement(serverContract)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const serverRouter = os.router({
  compatibility: {
    get: os.compatibility.get.handler(async ({ context }) =>
      toCompatibility(
        await context.queryBus.execute(toGetCompatibilityQuery()),
      ),
    ),
  },
  account: {
    me: os.account.me
      .use(signedInMiddleware)
      .handler(async ({ context }) =>
        toAccount(
          await context.queryBus.execute(toGetAccountQuery(context.viewer)),
          await context.queryBus.execute(toGetDocumentSettingsQuery()),
        ),
      ),
    rename: os.account.rename
      .use(signedInMiddleware)
      .handler(async ({ context, input }) =>
        toRenamedMember(
          await context.commandBus.execute(
            toRenameMemberCommand(input, context.viewer),
          ),
        ),
      ),
  },
  links: {
    createInvitation: os.links.createInvitation
      .use(signedInMiddleware)
      .handler(async ({ context, input }) =>
        toIssuedLink(
          await context.commandBus.execute(
            toCreateInvitationCommand(input, context.viewer),
          ),
        ),
      ),
    createReset: os.links.createReset
      .use(signedInMiddleware)
      .handler(async ({ context, input }) =>
        toIssuedLink(
          await context.commandBus.execute(
            toCreateResetCommand(input, context.viewer),
          ),
        ),
      ),
    revoke: os.links.revoke.handler(async ({ context, input }) => {
      await context.commandBus.execute(toRevokeLinkCommand(input));
      return toRevoked();
    }),
    inspect: os.links.inspect
      .use(rateLimitMiddleware)
      .handler(async ({ context, input }) =>
        toInspectedLink(
          await context.queryBus.execute(toInspectLinkQuery(input)),
          await context.queryBus.execute(toGetSendRulesQuery()),
        ),
      ),
    accept: os.links.accept
      .use(rateLimitMiddleware)
      .handler(async ({ context, input }) =>
        toAcceptedLink(
          await context.commandBus.execute(toAcceptLinkCommand(input)),
        ),
      ),
  },
  devices: {
    list: os.devices.list
      .use(signedInMiddleware)
      .handler(async ({ context }) =>
        toDevices(
          await context.queryBus.execute(toListDevicesQuery(context.viewer)),
        ),
      ),
    signOut: os.devices.signOut
      .use(signedInMiddleware)
      .handler(async ({ context, input }) => {
        await context.commandBus.execute(
          toSignOutDeviceCommand(input, context.viewer),
        );
        return toSignedOut();
      }),
  },
  members: {
    list: os.members.list.handler(async ({ context }) =>
      toMembers(await context.queryBus.execute(toListMembersQuery())),
    ),
    directory: os.members.directory.handler(async ({ context }) =>
      toMemberDirectory(
        await context.queryBus.execute(toListMemberDirectoryQuery()),
      ),
    ),
    remove: os.members.remove
      .use(signedInMiddleware)
      .handler(async ({ context, input }) =>
        toDevicesSignedOut(
          await context.commandBus.execute(
            toRemoveMemberCommand(input, context.viewer),
          ),
        ),
      ),
    resetPassword: os.members.resetPassword
      .use(signedInMiddleware)
      .handler(async ({ context, input }) =>
        toDevicesSignedOut(
          await context.commandBus.execute(
            toResetPasswordCommand(input, context.viewer),
          ),
        ),
      ),
  },
  sync: {
    push: os.sync.push
      .use(signedInMiddleware)
      .handler(async ({ context, input }) =>
        toPushed(
          await context.commandBus.execute(
            toPushMutationsCommand(input, context.viewer),
          ),
        ),
      ),
    pull: os.sync.pull
      .use(signedInMiddleware)
      .handler(async ({ context, input }) =>
        toPulled(
          await context.queryBus.execute(
            toPullChangesQuery(input, context.viewer),
          ),
        ),
      ),
  },
  documents: documentsRouter,
  conversations: conversationsRouter,
  load: loadRouter,
  skillUses: skillUsesRouter,
  flowStepStarts: flowStepStartsRouter,
  frictions: frictionsRouter,
  costs: costsRouter,
  insights: insightsRouter,
  storage: storageRouter,
  sending: sendingRouter,
  serverUpdate: serverUpdateRouter,
});

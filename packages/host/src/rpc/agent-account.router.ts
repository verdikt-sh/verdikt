import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetAgentAccountOverviewQuery,
  toAgentAccountOverviewSnapshot,
  toAddedAgentAccount,
  toGetSpaceChangeFactsQuery,
  toSpaceChangeFacts,
  toAgentAccountDone,
  toAddAgentAccountCommand,
  toSignInAgentAccountCommand,
  toEnterSignInCodeCommand,
  toCancelSignInCommand,
  toRemoveAgentAccountCommand,
  toChangeSpaceAccountCommand,
  toChooseSessionAccountCommand,
} from "@repo/host/rpc/mappers/agent-account.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const agentAccountRouter = {
  overview: os.agentAccount.overview.handler(async ({ context, input }) =>
    toAgentAccountOverviewSnapshot(
      await context.queryBus.execute(toGetAgentAccountOverviewQuery(input)),
    ),
  ),
  watchOverview: os.agentAccount.watchOverview.handler(
    ({ context, input, signal }) =>
      context.agentAccounts.watchOverview(input, { signal }),
  ),
  add: os.agentAccount.add.handler(async ({ context, input }) =>
    toAddedAgentAccount(
      await context.commandBus.execute(toAddAgentAccountCommand(input)),
    ),
  ),
  watchSignIn: os.agentAccount.watchSignIn.handler(
    ({ context, input, signal }) =>
      context.agentAccounts.watchSignIn(input, { signal }),
  ),
  changeFacts: os.agentAccount.changeFacts.handler(async ({ context, input }) =>
    toSpaceChangeFacts(
      await context.queryBus.execute(toGetSpaceChangeFactsQuery(input)),
    ),
  ),
  signIn: os.agentAccount.signIn.handler(async ({ context, input }) =>
    toAgentAccountDone(
      await context.commandBus.execute(toSignInAgentAccountCommand(input)),
    ),
  ),
  enterCode: os.agentAccount.enterCode.handler(async ({ context, input }) =>
    toAgentAccountDone(
      await context.commandBus.execute(toEnterSignInCodeCommand(input)),
    ),
  ),
  cancelSignIn: os.agentAccount.cancelSignIn.handler(
    async ({ context, input }) =>
      toAgentAccountDone(
        await context.commandBus.execute(toCancelSignInCommand(input)),
      ),
  ),
  remove: os.agentAccount.remove.handler(async ({ context, input }) =>
    toAgentAccountDone(
      await context.commandBus.execute(toRemoveAgentAccountCommand(input)),
    ),
  ),
  changeSpaceAccount: os.agentAccount.changeSpaceAccount.handler(
    async ({ context, input }) =>
      toAgentAccountDone(
        await context.commandBus.execute(toChangeSpaceAccountCommand(input)),
      ),
  ),
  chooseForSession: os.agentAccount.chooseForSession.handler(
    async ({ context, input }) =>
      toAgentAccountDone(
        await context.commandBus.execute(toChooseSessionAccountCommand(input)),
      ),
  ),
};

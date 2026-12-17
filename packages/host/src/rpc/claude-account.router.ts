import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAddClaudeAccountCommand,
  toCancelSignInCommand,
  toRemoveClaudeAccountCommand,
  toClaudeAccount,
  toClaudeAccountDone,
  toClaudeAccountList,
  toEnterSignInCodeCommand,
  toListClaudeAccountsQuery,
  toRenameClaudeAccountCommand,
  toSignInClaudeAccountAgainCommand,
} from "@repo/host/rpc/mappers/claude-account.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const claudeAccountRouter = {
  list: os.claudeAccount.list.handler(async ({ context }) =>
    toClaudeAccountList(
      await context.queryBus.execute(toListClaudeAccountsQuery()),
    ),
  ),
  add: os.claudeAccount.add.handler(async ({ context, input }) =>
    toClaudeAccount(
      await context.commandBus.execute(toAddClaudeAccountCommand(input)),
    ),
  ),
  rename: os.claudeAccount.rename.handler(async ({ context, input }) =>
    toClaudeAccount(
      await context.commandBus.execute(toRenameClaudeAccountCommand(input)),
    ),
  ),
  signInAgain: os.claudeAccount.signInAgain.handler(
    async ({ context, input }) =>
      toClaudeAccountDone(
        await context.commandBus.execute(
          toSignInClaudeAccountAgainCommand(input),
        ),
      ),
  ),
  watchSignIn: os.claudeAccount.watchSignIn.handler(
    ({ context, input, signal }) =>
      context.claudeAccounts.watchSignIn(input, { signal }),
  ),
  enterSignInCode: os.claudeAccount.enterSignInCode.handler(
    async ({ context, input }) =>
      toClaudeAccountDone(
        await context.commandBus.execute(toEnterSignInCodeCommand(input)),
      ),
  ),
  cancelSignIn: os.claudeAccount.cancelSignIn.handler(
    async ({ context, input }) =>
      toClaudeAccountDone(
        await context.commandBus.execute(toCancelSignInCommand(input)),
      ),
  ),
  remove: os.claudeAccount.remove.handler(async ({ context, input }) =>
    toClaudeAccountDone(
      await context.commandBus.execute(toRemoveClaudeAccountCommand(input)),
    ),
  ),
};

import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetFlowSignInQuery,
  toGetSignInAgainQuery,
  toServerSignIn,
  toServerSignInSettled,
  toSignInFlowServerCommand,
  toSignInServerAgainCommand,
} from "@repo/host/rpc/mappers/mcp-server.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const mcpServerRouter = {
  signIn: os.mcpServer.signIn.handler(async ({ context, input }) =>
    toServerSignIn(
      await context.commandBus.execute(toSignInFlowServerCommand(input)),
    ),
  ),
  signInSettled: os.mcpServer.signInSettled.handler(
    async ({ context, input }) =>
      toServerSignInSettled(
        await context.queryBus.execute(toGetFlowSignInQuery(input)),
      ),
  ),
  signInAgain: os.mcpServer.signInAgain.handler(async ({ context, input }) =>
    toServerSignIn(
      await context.commandBus.execute(toSignInServerAgainCommand(input)),
    ),
  ),
  signInSettledAgain: os.mcpServer.signInSettledAgain.handler(
    async ({ context, input }) =>
      toServerSignInSettled(
        await context.queryBus.execute(toGetSignInAgainQuery(input)),
      ),
  ),
};

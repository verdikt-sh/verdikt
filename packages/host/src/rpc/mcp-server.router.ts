import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetFlowSignInQuery,
  toServerSignIn,
  toServerSignInSettled,
  toSignInFlowServerCommand,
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
};

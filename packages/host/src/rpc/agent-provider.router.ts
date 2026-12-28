import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAgentList,
  toAgentModels,
  toAgentSignIn,
  toFindAgentQuery,
  toFoundAgent,
  toListAgentModelsQuery,
  toListAgentsQuery,
  toReadAgentSignInQuery,
} from "@repo/host/rpc/mappers/agent-provider.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const agentProviderRouter = {
  list: os.agentProvider.list.handler(async ({ context }) =>
    toAgentList(await context.queryBus.execute(toListAgentsQuery())),
  ),
  find: os.agentProvider.find.handler(async ({ context, input }) =>
    toFoundAgent(await context.queryBus.execute(toFindAgentQuery(input))),
  ),
  signIn: os.agentProvider.signIn.handler(async ({ context, input }) =>
    toAgentSignIn(
      await context.queryBus.execute(toReadAgentSignInQuery(input)),
    ),
  ),
  models: os.agentProvider.models.handler(async ({ context, input }) =>
    toAgentModels(
      await context.queryBus.execute(toListAgentModelsQuery(input)),
    ),
  ),
};

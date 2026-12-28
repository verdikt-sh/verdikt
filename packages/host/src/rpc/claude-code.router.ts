import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toClaudeCode,
  toClaudeModels,
  toFindClaudeCodeQuery,
  toListClaudeModelsQuery,
} from "@repo/host/rpc/mappers/claude-code.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const claudeCodeRouter = {
  find: os.claudeCode.find.handler(async ({ context }) =>
    toClaudeCode(await context.queryBus.execute(toFindClaudeCodeQuery())),
  ),
  models: os.claudeCode.models.handler(async ({ context, input }) =>
    toClaudeModels(
      await context.queryBus.execute(toListClaudeModelsQuery(input)),
    ),
  ),
};

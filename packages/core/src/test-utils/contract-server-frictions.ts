import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import { frictionsContract } from "@repo/server-contract/frictions.contract";

export function frictionsRouterOf(
  api: ServerApiPort,
): Router<typeof frictionsContract, StubContext> {
  const os = implement(frictionsContract).$context<StubContext>();
  return {
    report: os.report.handler(async ({ context, input }) =>
      valueOf(
        await api.frictions.report(
          keyOf(context),
          input.frictions.map((friction) => ({
            ...friction,
            agent: friction.agent ?? "claude",
            agentVersion: friction.agentVersion ?? friction.claudeCodeVersion,
          })),
        ),
      ),
    ),
  };
}

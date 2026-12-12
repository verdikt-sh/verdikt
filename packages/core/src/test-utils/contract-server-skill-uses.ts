import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import { skillUsesContract } from "@repo/server-contract/skill-uses.contract";

export function skillUsesRouterOf(
  api: ServerApiPort,
): Router<typeof skillUsesContract, StubContext> {
  const os = implement(skillUsesContract).$context<StubContext>();
  return {
    append: os.append.handler(async ({ context, input }) => ({
      stored: valueOf(
        await api.appendSkillUses(
          keyOf(context),
          input.uses.map((use) => ({
            ...use,
            flowSteps: use.flowSteps ?? null,
          })),
        ),
      ).stored,
    })),
  };
}

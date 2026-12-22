import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import { flowStepStartsContract } from "@repo/server-contract/flow-step-starts.contract";
import { skillUsesContract } from "@repo/server-contract/skill-uses.contract";

function skillUsesRouterOf(
  api: ServerApiPort,
): Router<typeof skillUsesContract, StubContext> {
  const os = implement(skillUsesContract).$context<StubContext>();
  return {
    append: os.append.handler(async ({ context, input }) => ({
      stored: valueOf(
        await api.skillUses.append(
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

function flowStepStartsRouterOf(
  api: ServerApiPort,
): Router<typeof flowStepStartsContract, StubContext> {
  const os = implement(flowStepStartsContract).$context<StubContext>();
  return {
    append: os.append.handler(async ({ context, input }) => ({
      stored: valueOf(
        await api.skillUses.appendFlowStepStarts(keyOf(context), input.starts),
      ).stored,
    })),
  };
}

interface SkillUsesRouters {
  skillUses: Router<typeof skillUsesContract, StubContext>;
  flowStepStarts: Router<typeof flowStepStartsContract, StubContext>;
}

export function skillUsesRoutersOf(api: ServerApiPort): SkillUsesRouters {
  return {
    skillUses: skillUsesRouterOf(api),
    flowStepStarts: flowStepStartsRouterOf(api),
  };
}

import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import { costsContract } from "@repo/server-contract/costs.contract";

export function costsRouterOf(
  api: ServerApiPort,
): Router<typeof costsContract, StubContext> {
  const os = implement(costsContract).$context<StubContext>();
  return {
    append: os.append.handler(async ({ context, input }) =>
      valueOf(await api.costs.append(keyOf(context), input)),
    ),
    forget: os.forget.handler(async ({ context, input }) =>
      valueOf(await api.costs.forget(keyOf(context), input)),
    ),
    pull: os.pull.handler(async ({ context, input }) =>
      valueOf(await api.costs.pull(keyOf(context), input)),
    ),
  };
}

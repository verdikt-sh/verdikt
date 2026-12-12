import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import { loadContract } from "@repo/server-contract/load.contract";

export function loadRouterOf(
  api: ServerApiPort,
): Router<typeof loadContract, StubContext> {
  const os = implement(loadContract).$context<StubContext>();
  return {
    putHours: os.putHours.handler(async ({ context, input }) =>
      valueOf(await api.load.putHours(keyOf(context), input.rows)),
    ),
    share: os.share.handler(async ({ context, input }) => {
      valueOf(await api.load.share(keyOf(context), input.shares));
      return {};
    }),
  };
}

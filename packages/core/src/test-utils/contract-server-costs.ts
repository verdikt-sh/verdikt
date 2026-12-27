import { implement, ORPCError, type Router } from "@orpc/server";
import type { StubContext } from "@repo/core/test-utils/contract-server-answers";
import { costsContract } from "@repo/server-contract/costs.contract";

function neverSent(): never {
  throw new ORPCError("STUB.COSTS_NOT_SENT", { status: 501 });
}

export function costsRouterOf(): Router<typeof costsContract, StubContext> {
  const os = implement(costsContract).$context<StubContext>();
  return {
    append: os.append.handler(neverSent),
    forget: os.forget.handler(neverSent),
    pull: os.pull.handler(neverSent),
  };
}

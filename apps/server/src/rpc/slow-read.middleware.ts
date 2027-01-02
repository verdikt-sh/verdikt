import { os } from "@orpc/server";

import type { ServerContext } from "~/rpc/server.context";

export const slowReadMiddleware = os
  .$context<ServerContext>()
  .middleware(({ context, next, signal }) =>
    context.slowReads.inSlowLane(signal ?? null, async () => next()),
  );

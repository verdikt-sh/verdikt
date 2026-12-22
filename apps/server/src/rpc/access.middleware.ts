import { os } from "@orpc/server";
import type { ProcedureMeta } from "@repo/server-contract/access";

import type { Viewer } from "~/access/viewer";
import type { ServerContext } from "~/rpc/server.context";

export const accessMiddleware = os
  .$context<ServerContext>()
  .$meta<ProcedureMeta>({ access: null })
  .middleware(async ({ context, next, procedure }) => {
    const viewer = await context.admission.admit(context, procedure);
    return next({ context: { viewer } });
  });

export const signedInMiddleware = os
  .$context<{ viewer: Viewer | null }>()
  .middleware(({ context, next }) => {
    if (context.viewer === null) {
      throw new Error(
        "a procedure that needs a member declares an access that admits anyone",
      );
    }
    return next({ context: { viewer: context.viewer } });
  });

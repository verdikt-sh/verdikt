import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  refusedOr,
  type StubContext,
} from "@repo/core/test-utils/contract-server-answers";
import { serverUpdateContract } from "@repo/server-contract/server-update.contract";

export function serverUpdateRouterOf({
  updates,
}: ServerApiPort): Router<typeof serverUpdateContract, StubContext> {
  const os = implement(serverUpdateContract).$context<StubContext>();
  return {
    read: os.read.handler(async ({ context, errors }) =>
      refusedOr(await updates.read(keyOf(context)), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
    start: os.start.handler(async ({ context, input, errors }) => {
      refusedOr(await updates.start(keyOf(context), input.version), {
        forbidden: errors["AUTH.FORBIDDEN"],
        "not-offered": errors["SERVER_UPDATE.NOT_OFFERED"],
        "version-refused": errors["SERVER_UPDATE.VERSION_REFUSED"],
        "release-unread": errors["SERVER_UPDATE.RELEASE_UNREAD"],
        running: errors["SERVER_UPDATE.RUNNING"],
        "not-allowed": errors["SERVER_UPDATE.NOT_ALLOWED"],
        pinned: errors["SERVER_UPDATE.PINNED"],
        "other-image": errors["SERVER_UPDATE.OTHER_IMAGE"],
        "host-unreachable": errors["SERVER_UPDATE.HOST_UNREACHABLE"],
      });
      return {};
    }),
  };
}

import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetPutBackQuery,
  toPutBackRead,
  toPutBackSeen,
  toReadPutBackCommand,
} from "@repo/host/rpc/mappers/checkpoint.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const checkpointRouter = {
  putBack: os.checkpoint.putBack.handler(async ({ context, input }) =>
    toPutBackRead(await context.queryBus.execute(toGetPutBackQuery(input))),
  ),
  putBackSeen: os.checkpoint.putBackSeen.handler(async ({ context, input }) =>
    toPutBackSeen(
      await context.commandBus.execute(toReadPutBackCommand(input)),
    ),
  ),
};

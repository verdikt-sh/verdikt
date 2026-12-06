import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toAppendSkillUsesCommand,
  toSkillUsesStored,
} from "~/rpc/mappers/skill-uses.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.skillUses)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const skillUsesRouter = {
  append: os.append
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toSkillUsesStored(
        await context.commandBus.execute(
          toAppendSkillUsesCommand(input, context.viewer),
        ),
      ),
    ),
};

import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toHasMemberCommentsQuery,
  toMoveTaskToOrganisationCommand,
  toMoveTaskToPersonalCommand,
  toMoveToPersonalFacts,
  toTaskDone,
} from "@repo/host/rpc/mappers/task.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const taskMoveRouter = {
  moveToOrganisation: os.task.moveToOrganisation.handler(
    async ({ context, input }) =>
      toTaskDone(
        await context.commandBus.execute(
          toMoveTaskToOrganisationCommand(input),
        ),
      ),
  ),
  moveToPersonal: os.task.moveToPersonal.handler(async ({ context, input }) =>
    toTaskDone(
      await context.commandBus.execute(toMoveTaskToPersonalCommand(input)),
    ),
  ),
  moveToPersonalFacts: os.task.moveToPersonalFacts.handler(
    async ({ context, input }) =>
      toMoveToPersonalFacts(
        await context.queryBus.execute(toHasMemberCommentsQuery(input)),
      ),
  ),
};

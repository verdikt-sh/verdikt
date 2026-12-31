import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { RolePermissions } from "~/auth/role-permissions";
import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toGetStorageBreakdownQuery,
  toGetStoragePoliciesQuery,
  toGetStorageQuery,
  toGetStorageStatusQuery,
  toPreviewStorageLimitQuery,
  toPreviewStoragePolicyQuery,
  toSetStorageLimitCommand,
  toSetStoragePolicyCommand,
  toStorage,
  toStorageBreakdown,
  toStorageLimitPreview,
  toStorageLimitSet,
  toStoragePolicies,
  toStoragePolicy,
  toStoragePolicyUndone,
  toStoragePreview,
  toStorageStatus,
  toUndoStoragePolicyCommand,
} from "~/rpc/mappers/storage.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.storage)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

const permissions = new RolePermissions();

export const storageRouter = {
  status: os.status.use(signedInMiddleware).handler(async ({ context }) =>
    toStorageStatus(
      await context.queryBus.execute(
        toGetStorageStatusQuery({
          detailed: permissions
            .of(context.viewer.role)
            .includes("storage:manage"),
        }),
      ),
    ),
  ),
  policies: os.policies.handler(async ({ context }) =>
    toStoragePolicies(
      await context.queryBus.execute(toGetStoragePoliciesQuery()),
    ),
  ),
  read: os.read.handler(async ({ context, input }) =>
    toStorage(await context.queryBus.execute(toGetStorageQuery(input))),
  ),
  previewPolicy: os.previewPolicy.handler(async ({ context, input }) =>
    toStoragePreview(
      await context.queryBus.execute(toPreviewStoragePolicyQuery(input)),
    ),
  ),
  setPolicy: os.setPolicy
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toStoragePolicy(
        await context.commandBus.execute(
          toSetStoragePolicyCommand(input, context.viewer),
        ),
      ),
    ),
  undoPolicy: os.undoPolicy.handler(async ({ context, input }) =>
    toStoragePolicyUndone(
      await context.commandBus.execute(toUndoStoragePolicyCommand(input)),
    ),
  ),
  previewLimit: os.previewLimit.handler(async ({ context, input }) =>
    toStorageLimitPreview(
      await context.queryBus.execute(toPreviewStorageLimitQuery(input)),
    ),
  ),
  setLimit: os.setLimit
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toStorageLimitSet(
        await context.commandBus.execute(
          toSetStorageLimitCommand(input, context.viewer),
        ),
      ),
    ),
  breakdown: os.breakdown.handler(async ({ context }) =>
    toStorageBreakdown(
      await context.queryBus.execute(toGetStorageBreakdownQuery()),
    ),
  ),
};

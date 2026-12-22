import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetVariantChangesQuery,
  toGetVariantCompareQuery,
  toGetVariantFileDiffQuery,
  toVariantChanges,
  toVariantDiff,
} from "@repo/host/rpc/mappers/variant.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const variantRouter = {
  changes: os.variant.changes.handler(async ({ context, input }) =>
    toVariantChanges(
      await context.queryBus.execute(toGetVariantChangesQuery(input)),
    ),
  ),
  fileDiff: os.variant.fileDiff.handler(async ({ context, input }) =>
    toVariantDiff(
      await context.queryBus.execute(toGetVariantFileDiffQuery(input)),
    ),
  ),
  compare: os.variant.compare.handler(async ({ context, input }) =>
    toVariantDiff(
      await context.queryBus.execute(toGetVariantCompareQuery(input)),
    ),
  ),
};

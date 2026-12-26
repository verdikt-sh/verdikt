import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toChooseVersionCommand,
  toVersionChoice,
  toGetVariantChangesQuery,
  toGetVariantCompareQuery,
  toGetVariantFileDiffQuery,
  toGetLeftConflictQuery,
  toLeftConflict,
  toMergePutBack,
  toPutBackMergeCommand,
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
  leftConflict: os.variant.leftConflict.handler(async ({ context, input }) =>
    toLeftConflict(
      await context.queryBus.execute(toGetLeftConflictQuery(input)),
    ),
  ),
  putBackMerge: os.variant.putBackMerge.handler(async ({ context, input }) =>
    toMergePutBack(
      await context.commandBus.execute(toPutBackMergeCommand(input)),
    ),
  ),
  chooseVersion: os.variant.chooseVersion.handler(async ({ context, input }) =>
    toVersionChoice(
      await context.commandBus.execute(toChooseVersionCommand(input)),
    ),
  ),
};

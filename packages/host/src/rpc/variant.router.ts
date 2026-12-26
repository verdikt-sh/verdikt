import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetVariantStepQuery,
  toGetVariantFileDiffQuery,
  toVariantStep,
  toChooseVersionCommand,
  toVersionChoice,
  toGetLeftConflictQuery,
  toLeftConflict,
  toMergePutBack,
  toPutBackMergeCommand,
  toVariantDiff,
} from "@repo/host/rpc/mappers/variant.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const variantRouter = {
  step: os.variant.step.handler(async ({ context, input }) =>
    toVariantStep(await context.queryBus.execute(toGetVariantStepQuery(input))),
  ),
  fileDiff: os.variant.fileDiff.handler(async ({ context, input }) =>
    toVariantDiff(
      await context.queryBus.execute(toGetVariantFileDiffQuery(input)),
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

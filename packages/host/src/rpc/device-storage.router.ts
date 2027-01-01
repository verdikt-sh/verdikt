import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toBringBackItemsCommand,
  toBroughtBack,
  toChangeStorageChoicesCommand,
  toClearCachesCommand,
  toCustomRulePreviews,
  toDeviceStorageChoices,
  toFreeUpGroups,
  toFreeUpSpaceCommand,
  toGetStorageChoicesQuery,
  toGetStorageOverviewQuery,
  toKeepRulePreview,
  toListFreeUpGroupsQuery,
  toListMoveStatusesQuery,
  toListOnlyThereQuery,
  toListPendingRemovalsQuery,
  toListStoredItemsQuery,
  toMoveStatuses,
  toPendingRemovals,
  toPreviewCustomRulesQuery,
  toMeasureStorageCommand,
  toPreviewKeepRuleQuery,
  toRemoveStoredItemsCommand,
  toStorageDone,
  toStorageOverview,
  toStoredItemsPage,
  toStoredSize,
  toUndoRemovalCommand,
  toGetSendCoverageQuery,
  toGetSendRulesQuery,
  toOrganisationSendRules,
  toSendCoverage,
  toSendRuleSet,
  toSetSendRuleCommand,
} from "@repo/host/rpc/mappers/device-storage.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const deviceStorageRouter = {
  overview: os.deviceStorage.overview.handler(async ({ context }) =>
    toStorageOverview(
      await context.queryBus.execute(toGetStorageOverviewQuery()),
    ),
  ),
  measure: os.deviceStorage.measure.handler(async ({ context }) =>
    toStorageDone(await context.commandBus.execute(toMeasureStorageCommand())),
  ),
  items: os.deviceStorage.items.handler(async ({ context, input }) =>
    toStoredItemsPage(
      await context.queryBus.execute(toListStoredItemsQuery(input)),
    ),
  ),
  choices: os.deviceStorage.choices.handler(async ({ context }) =>
    toDeviceStorageChoices(
      await context.queryBus.execute(toGetStorageChoicesQuery()),
    ),
  ),
  changeChoices: os.deviceStorage.changeChoices.handler(
    async ({ context, input }) =>
      toStorageDone(
        await context.commandBus.execute(toChangeStorageChoicesCommand(input)),
      ),
  ),
  previewRule: os.deviceStorage.previewRule.handler(
    async ({ context, input }) =>
      toKeepRulePreview(
        await context.queryBus.execute(toPreviewKeepRuleQuery(input)),
      ),
  ),
  previewCustomRules: os.deviceStorage.previewCustomRules.handler(
    async ({ context, input }) =>
      toCustomRulePreviews(
        await context.queryBus.execute(toPreviewCustomRulesQuery(input)),
      ),
  ),
  pendingRemovals: os.deviceStorage.pendingRemovals.handler(
    async ({ context }) =>
      toPendingRemovals(
        await context.queryBus.execute(toListPendingRemovalsQuery()),
      ),
  ),
  undoRemoval: os.deviceStorage.undoRemoval.handler(
    async ({ context, input }) =>
      toStorageDone(
        await context.commandBus.execute(toUndoRemovalCommand(input)),
      ),
  ),
  freeUpGroups: os.deviceStorage.freeUpGroups.handler(async ({ context }) =>
    toFreeUpGroups(await context.queryBus.execute(toListFreeUpGroupsQuery())),
  ),
  freeUp: os.deviceStorage.freeUp.handler(async ({ context, input }) =>
    toStoredSize(await context.commandBus.execute(toFreeUpSpaceCommand(input))),
  ),
  removeItems: os.deviceStorage.removeItems.handler(
    async ({ context, input }) =>
      toStoredSize(
        await context.commandBus.execute(toRemoveStoredItemsCommand(input)),
      ),
  ),
  bringBack: os.deviceStorage.bringBack.handler(async ({ context, input }) =>
    toBroughtBack(
      await context.commandBus.execute(toBringBackItemsCommand(input)),
    ),
  ),
  moves: os.deviceStorage.moves.handler(async ({ context }) =>
    toMoveStatuses(await context.queryBus.execute(toListMoveStatusesQuery())),
  ),
  onlyOnServer: os.deviceStorage.onlyOnServer.handler(
    async ({ context, input }) =>
      toMoveStatuses(
        await context.queryBus.execute(toListOnlyThereQuery(input)),
      ),
  ),
  clearCaches: os.deviceStorage.clearCaches.handler(async ({ context }) =>
    toStoredSize(await context.commandBus.execute(toClearCachesCommand())),
  ),
  watchChanges: os.deviceStorage.watchChanges.handler(
    ({ context, input, signal }) =>
      context.deviceStorage.watch(input, { signal }),
  ),
  sendRules: os.deviceStorage.sendRules.handler(async ({ context, input }) =>
    toOrganisationSendRules(
      await context.queryBus.execute(toGetSendRulesQuery(input)),
    ),
  ),
  setSendRule: os.deviceStorage.setSendRule.handler(
    async ({ context, input }) =>
      toSendRuleSet(
        await context.commandBus.execute(toSetSendRuleCommand(input)),
      ),
  ),
  sendCoverage: os.deviceStorage.sendCoverage.handler(
    async ({ context, input }) =>
      toSendCoverage(
        await context.queryBus.execute(toGetSendCoverageQuery(input)),
      ),
  ),
};

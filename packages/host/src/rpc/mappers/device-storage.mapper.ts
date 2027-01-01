import { BringBackItemsCommand } from "@repo/core/modules/device-storage/commands/bring-back-items/bring-back-items.command";
import { ChangeStorageChoicesCommand } from "@repo/core/modules/device-storage/commands/change-storage-choices/change-storage-choices.command";
import { ClearCachesCommand } from "@repo/core/modules/device-storage/commands/clear-caches/clear-caches.command";
import { FreeUpSpaceCommand } from "@repo/core/modules/device-storage/commands/free-up-space/free-up-space.command";
import { MeasureStorageCommand } from "@repo/core/modules/device-storage/commands/measure-storage/measure-storage.command";
import { RemoveStoredItemsCommand } from "@repo/core/modules/device-storage/commands/remove-stored-items/remove-stored-items.command";
import { UndoRemovalCommand } from "@repo/core/modules/device-storage/commands/undo-removal/undo-removal.command";
import type {
  BroughtBackItems,
  ItemWithPins,
  StoredSize as DeviceStoredSize,
} from "@repo/core/modules/device-storage/device-storage.service";
import { GetStorageChoicesQuery } from "@repo/core/modules/device-storage/queries/get-storage-choices/get-storage-choices.query";
import type { GetStorageChoicesResponseDto } from "@repo/core/modules/device-storage/queries/get-storage-choices/get-storage-choices.response.dto";
import { GetStorageOverviewQuery } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.query";
import type { GetStorageOverviewResponseDto } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.response.dto";
import { ListFreeUpGroupsQuery } from "@repo/core/modules/device-storage/queries/list-free-up-groups/list-free-up-groups.query";
import type { ListFreeUpGroupsResponseDto } from "@repo/core/modules/device-storage/queries/list-free-up-groups/list-free-up-groups.response.dto";
import { ListMoveStatusesQuery } from "@repo/core/modules/device-storage/queries/list-move-statuses/list-move-statuses.query";
import type { ListMoveStatusesResponseDto } from "@repo/core/modules/device-storage/queries/list-move-statuses/list-move-statuses.response.dto";
import { ListOnlyThereQuery } from "@repo/core/modules/device-storage/queries/list-only-there/list-only-there.query";
import { ListPendingRemovalsQuery } from "@repo/core/modules/device-storage/queries/list-pending-removals/list-pending-removals.query";
import type { ListPendingRemovalsResponseDto } from "@repo/core/modules/device-storage/queries/list-pending-removals/list-pending-removals.response.dto";
import { ListStoredItemsQuery } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.query";
import type { ListStoredItemsResponseDto } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.response.dto";
import { PreviewCustomRulesQuery } from "@repo/core/modules/device-storage/queries/preview-custom-rules/preview-custom-rules.query";
import type { PreviewCustomRulesResponseDto } from "@repo/core/modules/device-storage/queries/preview-custom-rules/preview-custom-rules.response.dto";
import { PreviewKeepRuleQuery } from "@repo/core/modules/device-storage/queries/preview-keep-rule/preview-keep-rule.query";
import type { PreviewKeepRuleResponseDto } from "@repo/core/modules/device-storage/queries/preview-keep-rule/preview-keep-rule.response.dto";
import type {
  BroughtBack,
  ChangeStorageChoicesInput,
  CustomRulePreview,
  CustomRulePreviews,
  DeviceStorageChoices,
  DeviceStorageOverview,
  FreeUpGroups,
  FreeUpInput,
  KeepRuleName,
  KeepRulePreview,
  MoveStatuses,
  OnlyOnServerInput,
  PendingRemovals,
  PreviewCustomRulesInput,
  PreviewKeepRuleInput,
  ScopeSettings,
  SendKind,
  StorageDone,
  StoredItem,
  StoredItemsInput,
  StoredItemsPage,
  StoredItemsRefsInput,
  StoredSize,
  UndoRemovalInput,
} from "@repo/sdk";
import { keepRuleNameSchema, sendKindSchema } from "@repo/sdk";

export {
  toGetSendCoverageQuery,
  toGetSendRulesQuery,
  toOrganisationSendRules,
  toSendCoverage,
  toSendRuleSet,
  toSetSendRuleCommand,
} from "@repo/host/rpc/mappers/send-rules.mapper";

export function toStorageDone(_done: void): StorageDone {
  return null;
}

export function toStoredSize({ bytes, count }: DeviceStoredSize): StoredSize {
  return { bytes, count };
}

export function toBroughtBack({
  bytes,
  count,
  missing,
  stayed,
}: BroughtBackItems): BroughtBack {
  return { bytes, count, missing, stayed };
}

export function toGetStorageOverviewQuery(): GetStorageOverviewQuery {
  return new GetStorageOverviewQuery();
}

export function toStorageOverview({
  kinds,
  agents,
  totalBytes,
  isMeasuring,
  isLimitReached,
  isLimitStuck,
}: GetStorageOverviewResponseDto): DeviceStorageOverview {
  return {
    kinds: kinds.map(
      ({ kind, family, size, measuredAt, isUnread, canRemove }) => ({
        kind,
        family,
        size:
          size === null
            ? null
            : {
                bytes: size.bytes,
                count: size.count,
                byScope: size.byScope.map(({ scope, bytes, count }) => ({
                  scope,
                  bytes,
                  count,
                })),
              },
        measuredAt:
          measuredAt === null ? null : new Date(measuredAt).toISOString(),
        isUnread,
        canRemove,
      }),
    ),
    agents: agents.map(({ agent, path, bytes, measuredAt, isUnread }) => ({
      agent,
      path,
      bytes,
      measuredAt:
        measuredAt === null ? null : new Date(measuredAt).toISOString(),
      isUnread,
    })),
    totalBytes,
    isMeasuring,
    isLimitReached,
    isLimitStuck,
  };
}

export function toListStoredItemsQuery({
  kinds,
  scope,
  where,
  search,
  searchKinds,
  sort,
  groupBy,
  cursor,
  limit,
}: StoredItemsInput): ListStoredItemsQuery {
  return new ListStoredItemsQuery({
    kinds,
    scope,
    where,
    search,
    searchKinds,
    sort,
    groupBy,
    cursor,
    limit,
  });
}

function toStoredItem(item: ItemWithPins): StoredItem {
  return {
    kind: item.kind,
    id: item.id,
    name: item.name,
    bytes: item.bytes,
    taskId: item.taskId,
    taskTitle: item.taskTitle,
    person: item.person,
    repository: item.repository,
    organisationId: item.organisationId,
    isPersonal: item.isPersonal,
    archivedAt:
      item.archivedAt === null ? null : new Date(item.archivedAt).toISOString(),
    lastUsedAt:
      item.lastUsedAt === null ? null : new Date(item.lastUsedAt).toISOString(),
    where: item.where,
    comesBack: item.comesBack,
    isKept: item.isKept,
    pins: item.pins.map(({ kind, id }) => ({ kind, id })),
    isHeldOpen: item.isHeldOpen,
    leavesAt:
      item.leavesAt === null ? null : new Date(item.leavesAt).toISOString(),
  };
}

export function toStoredItemsPage({
  items,
  groups,
  total,
  unread,
  next,
}: ListStoredItemsResponseDto): StoredItemsPage {
  return {
    items: items.map(toStoredItem),
    groups: groups.map(({ key, name, bytes, count }) => ({
      key,
      name,
      bytes,
      count,
    })),
    total: toStoredSize(total),
    unread,
    next,
  };
}

export function toGetStorageChoicesQuery(): GetStorageChoicesQuery {
  return new GetStorageChoicesQuery();
}

function toScopeSettings({
  scope,
  chosen,
  keep,
  sends,
  serverKeeps,
  isServerKeepsUnread,
}: GetStorageChoicesResponseDto["scopes"][number]): ScopeSettings {
  return {
    scope,
    chosenKeep: keepRuleNameSchema.options.filter(
      (name: KeepRuleName) => chosen.keep[name] !== undefined,
    ),
    chosenSend: sendKindSchema.options.flatMap((kind: SendKind) => {
      const isSent = chosen.send[kind];
      return isSent === undefined ? [] : [{ kind, sends: isSent }];
    }),
    keep: {
      "run-code": keep["run-code"],
      "uncommitted-files": keep["uncommitted-files"],
      conversations: keep.conversations,
      "archived-documents": keep["archived-documents"],
      "session-events": keep["session-events"],
      load: keep.load,
      backups: keep.backups,
      ahead: keep.ahead,
      documentDays: keep.documentDays,
      onArchive: keep.onArchive,
    },
    sends: sends.map((answer) => ({
      kind: answer.kind,
      sends: answer.sends,
      rule: answer.rule,
      decidedBy: answer.decidedBy,
      isFull: answer.isFull,
    })),
    serverKeeps:
      serverKeeps?.map((rule) => ({
        kind: rule.kind,
        isKept: rule.isKept,
        days: rule.days,
        daysAfterArchive: rule.daysAfterArchive,
        maxBytes: rule.maxBytes,
        hasTotalLimit: rule.hasTotalLimit,
        whenFull: rule.whenFull,
        startsAt:
          rule.startsAt === null ? null : new Date(rule.startsAt).toISOString(),
      })) ?? null,
    isServerKeepsUnread,
  };
}

export function toDeviceStorageChoices({
  isReadable,
  choices,
  scopes,
}: GetStorageChoicesResponseDto): DeviceStorageChoices {
  return {
    isReadable,
    maxBytes: choices.maxBytes,
    atLimit: choices.atLimit,
    removeAgentFiles: choices.removeAgentFiles,
    loadOnHover: choices.loadOnHover,
    exceptions: choices.exceptions.map(({ subject, act }) => ({
      subject: { type: subject.type, id: subject.id, name: subject.name },
      act,
    })),
    customRules: choices.customRules.map(({ id, pattern, scope, action }) => ({
      id,
      pattern,
      scope,
      action,
    })),
    pinned: choices.pinned.map(({ kind, id }) => ({ kind, id })),
    scopes: scopes.map(toScopeSettings),
  };
}

export function toChangeStorageChoicesCommand({
  change,
}: ChangeStorageChoicesInput): ChangeStorageChoicesCommand {
  return new ChangeStorageChoicesCommand({ change });
}

export function toPreviewKeepRuleQuery({
  scope,
  keep,
  inherit = [],
}: PreviewKeepRuleInput): PreviewKeepRuleQuery {
  return new PreviewKeepRuleQuery({ scope, keep, inherit });
}

export function toKeepRulePreview({
  bytes,
  count,
  waits,
  leavesAt,
  items,
  stays,
  hidesSecrets,
}: PreviewKeepRuleResponseDto): KeepRulePreview {
  return {
    bytes,
    count,
    waits,
    leavesAt: leavesAt === null ? null : new Date(leavesAt).toISOString(),
    items: items.map(toStoredItem),
    stays:
      stays?.map(({ reason, bytes: held, count: stayingItems }) => ({
        reason,
        bytes: held,
        count: stayingItems,
      })) ?? null,
    hidesSecrets,
  };
}

export function toPreviewCustomRulesQuery({
  rules,
}: PreviewCustomRulesInput): PreviewCustomRulesQuery {
  return new PreviewCustomRulesQuery({ rules });
}

function toCustomRulePreview({
  pattern,
  scope,
  bytes,
  count,
  matches,
  notIgnored,
}: PreviewCustomRulesResponseDto[number]): CustomRulePreview {
  return {
    pattern,
    scope,
    bytes,
    count,
    matches: matches.map((match) => ({
      path: match.path,
      taskId: match.taskId,
      taskTitle: match.taskTitle,
      bytes: match.bytes,
      isInUse: match.isInUse,
      leavesAt:
        match.leavesAt === null ? null : new Date(match.leavesAt).toISOString(),
    })),
    notIgnored,
  };
}

export function toCustomRulePreviews(
  previews: PreviewCustomRulesResponseDto,
): CustomRulePreviews {
  return { previews: previews.map(toCustomRulePreview) };
}

export function toListPendingRemovalsQuery(): ListPendingRemovalsQuery {
  return new ListPendingRemovalsQuery();
}

export function toPendingRemovals(
  removals: ListPendingRemovalsResponseDto,
): PendingRemovals {
  return {
    removals: removals.map((removal) => ({
      id: removal.id,
      kind: removal.kind,
      scope: removal.scope,
      bytes: removal.bytes,
      count: removal.count,
      askedAt: new Date(removal.askedAt).toISOString(),
      leavesAt: new Date(removal.leavesAt).toISOString(),
      runningLeftMs: removal.runningLeftMs,
    })),
  };
}

export function toUndoRemovalCommand({
  removalId,
}: UndoRemovalInput): UndoRemovalCommand {
  return new UndoRemovalCommand({ removalId });
}

export function toListFreeUpGroupsQuery(): ListFreeUpGroupsQuery {
  return new ListFreeUpGroupsQuery();
}

export function toFreeUpGroups(
  groups: ListFreeUpGroupsResponseDto,
): FreeUpGroups {
  return {
    groups: groups.map(({ id, bytes, count }) => ({ id, bytes, count })),
  };
}

export function toFreeUpSpaceCommand({
  groups,
}: FreeUpInput): FreeUpSpaceCommand {
  return new FreeUpSpaceCommand({ groups });
}

export function toRemoveStoredItemsCommand({
  items,
}: StoredItemsRefsInput): RemoveStoredItemsCommand {
  return new RemoveStoredItemsCommand({ items });
}

export function toBringBackItemsCommand({
  items,
}: StoredItemsRefsInput): BringBackItemsCommand {
  return new BringBackItemsCommand({ items });
}

export function toListMoveStatusesQuery(): ListMoveStatusesQuery {
  return new ListMoveStatusesQuery();
}

export function toListOnlyThereQuery({
  orgId,
  taskId,
}: OnlyOnServerInput): ListOnlyThereQuery {
  return new ListOnlyThereQuery({ orgId, taskId });
}

export function toMoveStatuses(
  moves: ListMoveStatusesResponseDto,
): MoveStatuses {
  return {
    moves: moves.map((move) => ({
      kind: move.kind,
      id: move.id,
      name: move.name,
      bytes: move.bytes,
      taskId: move.taskId,
      taskTitle: move.taskTitle,
      organisationId: move.organisationId,
      state: move.state,
      reason: move.reason,
      leavesAt:
        move.leavesAt === null ? null : new Date(move.leavesAt).toISOString(),
    })),
  };
}

export function toMeasureStorageCommand(): MeasureStorageCommand {
  return new MeasureStorageCommand();
}

export function toClearCachesCommand(): ClearCachesCommand {
  return new ClearCachesCommand();
}

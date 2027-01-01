import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type {
  DeviceKind,
  StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  DeviceStorageNotAvailableException,
  StorageChoicesUnreadableException,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import {
  type CustomRulePreview,
  type FreeUpGroup,
  type FreeUpGroupId,
  type ItemRef,
  lastUsedAtOf,
  type PendingRemoval,
  type RulePreview,
  sizeOf,
  type StoredItem,
  type StoredSize,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { PendingRemovalAggregate } from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";
import {
  isRuled,
  KeepRuleDomainService,
} from "@repo/core/modules/device-storage/domain/services/keep-rule/keep-rule.domain-service";
import { RemovalGuardDomainService } from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type {
  DeviceStorageChoices,
  KeepRuleName,
  NewCustomRule,
  ScopeChoices,
  StorageChoicesChange,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { CustomRulesService } from "@repo/core/modules/device-storage/services/custom-rules/custom-rules.service";
import { FreeUpService } from "@repo/core/modules/device-storage/services/free-up/free-up.service";
import { ItemRemovalService } from "@repo/core/modules/device-storage/services/item-removal/item-removal.service";
import { LatestEventsService } from "@repo/core/modules/device-storage/services/latest-events/latest-events.service";
import { PendingRemovalsService } from "@repo/core/modules/device-storage/services/pending-removals/pending-removals.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";
import { StorageUpkeepService } from "@repo/core/modules/device-storage/services/storage-upkeep/storage-upkeep.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";

const PREVIEWED_ITEMS = 200;

const ALWAYS = () => Promise.resolve(true);

export interface KeepRuleAsked {
  scope: StorageScope;
  keep: ScopeChoices["keep"];
  inherit: readonly KeepRuleName[];
}

@Injectable()
export class StorageRemovalService {
  public constructor(
    private readonly removals: PendingRemovalsService,
    private readonly rules: CustomRulesService,
    private readonly freeing: FreeUpService,
    private readonly items: ItemRemovalService,
    private readonly kinds: StoredKindsService,
    private readonly choices: StorageChoicesService,
    private readonly chosen: StorageChoicesDomainService,
    private readonly keepRules: KeepRuleDomainService,
    private readonly guard: RemovalGuardDomainService,
    private readonly upkeep: StorageUpkeepService,
    private readonly moves: StorageMovesService,
    private readonly latest: LatestEventsService,
    private readonly clock: ClockService,
  ) {}

  public pending(): Promise<PendingRemoval[]> {
    return this.removals.pending();
  }

  public freeUpGroups(): Promise<FreeUpGroup[]> {
    return this.freeing.groups();
  }

  public async previewRule({
    scope,
    keep,
    inherit,
  }: KeepRuleAsked): Promise<RulePreview> {
    const before = await this.readable();
    const choices = this.chosen.changed(
      this.chosen.changed(before, {
        type: "choose",
        scope,
        keep,
        send: {},
      }),
      { type: "inherit", scope, keep: [...inherit], send: [] },
    );
    const leaving: StoredItem[] = [];
    for (const kind of [...Object.keys(keep), ...inherit].filter(isRuled)) {
      leaving.push(...(await this.leavingBy({ kind, scope, choices })));
    }
    leaving.push(...(await this.newlyLeaving({ before, after: choices })));
    if (this.chosen.isBackToLatest({ before, after: choices })) {
      leaving.push(...(await this.beyondLatest(choices)));
    }
    const moved = [...new Set([...Object.keys(keep), ...inherit])].filter(
      (kind) => this.moves.moves(kind),
    );
    const { moves, stays, hidesSecrets } = await this.moves.preview(moved, {
      scope,
      choices,
    });
    for (const kind of moved) {
      const ids = new Set(
        moves.flatMap((ref) => (ref.kind === kind ? [ref.id] : [])),
      );
      leaving.push(...(await this.movingBy(kind, ids)));
    }
    const waits = leaving.some(
      ({ kind, comesBack }) => comesBack === "no" && !this.moves.moves(kind),
    );
    const leavesAt = waits
      ? PendingRemovalAggregate.dueAfter(this.clock.now()).getTime()
      : null;
    return {
      ...sizeOf(leaving),
      waits,
      leavesAt,
      items: leaving
        .toSorted((one, other) => other.bytes - one.bytes)
        .slice(0, PREVIEWED_ITEMS)
        .map((item) => ({
          ...item,
          isKept: false,
          pins: [],
          lastUsedAt: lastUsedAtOf(item),
          leavesAt:
            item.comesBack === "no" && !this.moves.moves(item.kind)
              ? leavesAt
              : null,
        })),
      stays: moved.length === 0 ? null : stays,
      hidesSecrets,
    };
  }

  public previewCustomRules(
    rules: readonly Omit<NewCustomRule, "id">[],
  ): Promise<CustomRulePreview[]> {
    return this.rules.preview(rules);
  }

  public async change(change: StorageChoicesChange): Promise<void> {
    await this.removals.change(change);
    if (change.type === "save-rule" || change.type === "device") {
      this.upkeep.soon();
    }
  }

  public undo(removalId: string): Promise<void> {
    return this.removals.undo(removalId);
  }

  public freeUp(groups: readonly FreeUpGroupId[]): Promise<StoredSize> {
    return this.freeing.freeUp(groups);
  }

  public async remove(items: readonly ItemRef[]): Promise<StoredSize> {
    await this.readable();
    const wanted = Map.groupBy(items, ({ kind }) => kind);
    for (const kind of wanted.keys()) {
      if ((this.kinds.named(kind)?.remove ?? null) === null) {
        throw new DeviceStorageNotAvailableException(
          `The items of ${kind} cannot be removed by hand`,
        );
      }
    }
    const removed: StoredSize = { bytes: 0, count: 0 };
    for (const [kind, refs] of wanted) {
      const ids = new Set(refs.map(({ id }) => id));
      const { bytes, count } = await this.items.remove({
        kind,
        pick: (all, facts) =>
          all.filter(
            (item) => ids.has(item.id) && this.guard.mayLeave(item, facts),
          ),
        isAsked: ALWAYS,
      });
      removed.bytes += bytes;
      removed.count += count;
    }
    return removed;
  }

  public clearCaches(): Promise<StoredSize> {
    return this.freeing.clearCaches();
  }

  private async readable(): Promise<DeviceStorageChoices> {
    const choices = await this.choices.read();
    if (choices === null) {
      throw new StorageChoicesUnreadableException(
        "The storage choices are unreadable, so nothing is removed",
      );
    }
    return choices;
  }

  private async newlyLeaving({
    before,
    after,
  }: Record<"before" | "after", DeviceStorageChoices>): Promise<StoredItem[]> {
    const found: StoredItem[] = [];
    for (const kind of this.kinds.all()) {
      if (kind.leavingUnder === null) {
        continue;
      }
      const already = new Set(
        (await kind.leavingUnder(before)).map(({ id }) => id),
      );
      const items = (await kind.leavingUnder(after)).filter(
        ({ id }) => !already.has(id),
      );
      const facts = await this.items.factsOf(items);
      if (facts === null) {
        throw new DeviceStorageNotAvailableException(
          `What ${kind.name} holds could not be listed`,
        );
      }
      found.push(
        ...items.filter((item) =>
          this.guard.mayLeave(item, { ...facts, choices: after }),
        ),
      );
    }
    return found;
  }

  private async movingBy(
    kind: DeviceKind,
    ids: ReadonlySet<string>,
  ): Promise<StoredItem[]> {
    const stored = this.kinds.named(kind);
    const items = stored === null ? [] : await this.kinds.itemsOf(stored);
    if (items === null) {
      throw new DeviceStorageNotAvailableException(
        `What ${kind} holds could not be listed`,
      );
    }
    return items.filter(({ id }) => ids.has(id));
  }

  private async beyondLatest(
    choices: DeviceStorageChoices,
  ): Promise<StoredItem[]> {
    const beyond = await this.latest.beyond(choices);
    if (beyond === null) {
      throw new DeviceStorageNotAvailableException(
        "What is beyond the latest events could not be listed",
      );
    }
    return beyond;
  }

  private async leavingBy({
    kind,
    scope,
    choices,
  }: {
    kind: DeviceKind;
    scope: StorageScope;
    choices: DeviceStorageChoices;
  }): Promise<StoredItem[]> {
    const stored = this.kinds.named(kind);
    if (stored === null) {
      return [];
    }
    const items = await this.kinds.itemsOf(stored);
    const facts = items && (await this.items.factsOf(items));
    if (items === null || facts === null) {
      throw new DeviceStorageNotAvailableException(
        `What ${kind} holds could not be listed`,
      );
    }
    return this.keepRules
      .leaving(items, { ...facts, choices })
      .filter((one) => one.scope === scope)
      .map(({ item }) => item);
  }
}

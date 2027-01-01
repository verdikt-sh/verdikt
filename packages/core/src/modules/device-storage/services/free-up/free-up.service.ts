import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  type FreeUpGroup,
  type FreeUpGroupId,
  lastUsedAtOf,
  type StoredItem,
  type StoredSize,
  sizeOf,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import {
  DAY_MS,
  KeepRuleDomainService,
} from "@repo/core/modules/device-storage/domain/services/keep-rule/keep-rule.domain-service";
import {
  RemovalGuardDomainService,
  type RemovalFacts,
} from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { CustomRulesService } from "@repo/core/modules/device-storage/services/custom-rules/custom-rules.service";
import { ItemRemovalService } from "@repo/core/modules/device-storage/services/item-removal/item-removal.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";

const GROUPS = [
  "custom-rules",
  "backups",
  "caches",
  "member-documents",
] as const satisfies readonly FreeUpGroupId[];

const UNOPENED_DAYS = 3;

const ALWAYS = () => Promise.resolve(true);

interface PickedFrom {
  id: ItemGroupId;
  items: readonly StoredItem[];
  facts: RemovalFacts;
}

type ItemGroupId = Exclude<FreeUpGroupId, "custom-rules">;

@Injectable()
export class FreeUpService {
  private offeredBackups: ReadonlySet<string> | null = null;

  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly items: ItemRemovalService,
    private readonly rules: CustomRulesService,
    private readonly keepRules: KeepRuleDomainService,
    private readonly guard: RemovalGuardDomainService,
    private readonly clock: ClockService,
  ) {}

  public async groups(): Promise<FreeUpGroup[]> {
    const groups: FreeUpGroup[] = [];
    for (const id of GROUPS) {
      const size =
        id === "custom-rules"
          ? await this.rules.found()
          : sizeOf(await this.offered(id));
      if (size.count > 0) {
        groups.push({ id, ...size });
      }
    }
    return groups;
  }

  public async freeUp(asked: readonly FreeUpGroupId[]): Promise<StoredSize> {
    const freed: StoredSize = { bytes: 0, count: 0 };
    for (const id of GROUPS) {
      if (asked.includes(id)) {
        const { bytes, count } = await this.freeGroup(id);
        freed.bytes += bytes;
        freed.count += count;
      }
    }
    return freed;
  }

  public clearCaches(): Promise<StoredSize> {
    return this.freeGroup("caches");
  }

  private async freeGroup(id: FreeUpGroupId): Promise<StoredSize> {
    if (id === "custom-rules") {
      return this.rules.remove("now");
    }
    const shown = this.offeredBackups;
    const { bytes, count } = await this.items.remove({
      kind: id,
      pick: (items, facts) =>
        this.picked({ id, items, facts }).filter(
          (item) => id !== "backups" || shown?.has(item.id) === true,
        ),
      isAsked: ALWAYS,
    });
    return { bytes, count };
  }

  private async offered(id: ItemGroupId): Promise<StoredItem[]> {
    const kind = this.kinds.named(id satisfies DeviceKind);
    if (!kind?.remove) {
      return [];
    }
    const items = await this.kinds.itemsOf(kind);
    const facts = items && (await this.items.factsOf(items));
    const offered =
      items === null || facts === null ? [] : this.picked({ id, items, facts });
    if (id === "backups") {
      this.offeredBackups = new Set(offered.map((item) => item.id));
    }
    return offered;
  }

  private picked({ id, items, facts }: PickedFrom): StoredItem[] {
    const free = items.filter((item) => this.guard.mayLeave(item, facts));
    if (id === "caches") {
      return free;
    }
    if (id === "backups") {
      const ranks = this.keepRules.newestFirst(items);
      return free.filter((item) => (ranks.get(item.id) ?? 0) > 0);
    }
    const before = this.clock.now().getTime() - UNOPENED_DAYS * DAY_MS;
    return free.filter((item) => {
      const usedAt = lastUsedAtOf(item);
      return item.comesBack !== "no" && usedAt !== null && usedAt <= before;
    });
  }
}

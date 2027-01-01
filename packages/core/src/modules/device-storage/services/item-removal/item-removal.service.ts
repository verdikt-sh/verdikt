import { Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  DeviceStoredKind,
  StoredItem,
  StoredSize,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type { RemovalFacts } from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { TaskStorageSourceService } from "@repo/core/modules/device-storage/services/task-storage-source/task-storage-source.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const REMOVED_AT_ONCE = 50;

export type PickItems = (
  items: readonly StoredItem[],
  facts: RemovalFacts,
) => readonly StoredItem[];

export interface ItemRemoval {
  kind: DeviceKind;
  pick: PickItems;
  isAsked: (item: StoredItem | null) => Promise<boolean>;
}

export interface ItemsRemoved extends StoredSize {
  isDone: boolean;
}

interface Batch {
  asked: ItemRemoval;
  items: ReadonlyMap<string, StoredItem>;
  facts: RemovalFacts;
  leavingAt: Map<number, ReadonlySet<string>>;
  stoppedAt: Set<string>;
}

interface KindRemoval {
  kind: DeviceStoredKind;
  asked: ItemRemoval;
  removed: ItemsRemoved;
}

@Injectable()
export class ItemRemovalService {
  private readonly removals = new KeyedQueue();

  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly choices: StorageChoicesService,
    private readonly tasks: TaskStorageSourceService,
    private readonly sizes: StorageOverviewService,
    private readonly shown: StorageChangesService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
  ) {}

  public async factsOf(
    items: readonly StoredItem[],
  ): Promise<RemovalFacts | null> {
    const inUse = await this.tasks.inUseAmong(items);
    const choices = await this.choices.read();
    return choices && { choices, inUse, now: this.clock.now().getTime() };
  }

  public remove(asked: ItemRemoval): Promise<ItemsRemoved> {
    return this.removals.run(asked.kind, () => this.removeInTurn(asked));
  }

  private async removeInTurn(asked: ItemRemoval): Promise<ItemsRemoved> {
    const removed: ItemsRemoved = { bytes: 0, count: 0, isDone: false };
    const kind = this.kinds.named(asked.kind);
    if (!kind?.remove) {
      return removed;
    }
    try {
      removed.isDone = await this.removeAll({ kind, asked, removed });
    } catch (error) {
      this.logger.error("stored items could not be removed", {
        kind: asked.kind,
        err: error,
      });
    }
    if (removed.count > 0) {
      this.sizes.remeasure(asked.kind);
      this.shown.changed("removals");
    }
    return removed;
  }

  private async removeAll({
    kind,
    asked,
    removed,
  }: KindRemoval): Promise<boolean> {
    const { pick, isAsked } = asked;
    const { remove } = kind;
    if (remove === null) {
      return false;
    }
    const items = await this.kinds.itemsOf(kind);
    const facts = items === null ? null : await this.factsOf(items);
    if (items === null || facts === null) {
      return false;
    }
    const wanted = pick(items, facts);
    for (let at = 0; at < wanted.length; at += REMOVED_AT_ONCE) {
      const some = new Set(
        wanted.slice(at, at + REMOVED_AT_ONCE).map(({ id }) => id),
      );
      const held = at === 0 ? items : await this.kinds.itemsOf(kind);
      const version = this.shown.versionOf("choices");
      const isStillAsked = await isAsked(null);
      const now = held === null ? null : await this.factsOf(held);
      if (!isStillAsked || held === null || now === null) {
        return false;
      }
      const ids = pick(held, now)
        .map(({ id }) => id)
        .filter((id) => some.has(id));
      if (ids.length === 0) {
        continue;
      }
      const batch: Batch = {
        asked,
        items: new Map(held.map((item) => [item.id, item])),
        facts: now,
        leavingAt: new Map([[version, new Set(ids)]]),
        stoppedAt: new Set(),
      };
      const size = await remove(ids, (id) => this.mayLeave(batch, id));
      removed.bytes += size.bytes;
      removed.count += size.count;
      if (batch.stoppedAt.size > 0) {
        return false;
      }
    }
    return true;
  }

  private async mayLeave(batch: Batch, id: string): Promise<boolean> {
    const item = batch.items.get(id);
    if (item === undefined || batch.stoppedAt.size > 0) {
      return false;
    }
    if (!(await this.leavingNow(batch)).has(id)) {
      return false;
    }
    if (await batch.asked.isAsked(item)) {
      return true;
    }
    batch.stoppedAt.add(id);
    return false;
  }

  private async leavingNow({
    asked,
    items,
    facts,
    leavingAt,
  }: Batch): Promise<ReadonlySet<string>> {
    const version = this.shown.versionOf("choices");
    const known = leavingAt.get(version);
    if (known !== undefined) {
      return known;
    }
    const choices = await this.choices.read();
    const picked =
      choices === null
        ? []
        : asked.pick([...items.values()], { ...facts, choices });
    const leaving = new Set(picked.map(({ id }) => id));
    leavingAt.set(version, leaving);
    return leaving;
  }
}

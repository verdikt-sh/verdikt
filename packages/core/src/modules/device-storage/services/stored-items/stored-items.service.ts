import { Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  type BrowsedItem,
  type DeviceStoredKind,
  type ItemsAsked,
  type ItemsPage,
  type ItemWithPins,
  lastUsedAtOf,
  type StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import {
  ItemListingDomainService,
  type ListedItems,
} from "@repo/core/modules/device-storage/domain/services/item-listing/item-listing.domain-service";
import { RemovalGuardDomainService } from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { PendingRemovalsService } from "@repo/core/modules/device-storage/services/pending-removals/pending-removals.service";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { TaskStorageSourceService } from "@repo/core/modules/device-storage/services/task-storage-source/task-storage-source.service";

const OF_WORKTREES: readonly DeviceKind[] = ["ignored-files", "worktrees"];

const LISTED_AT_ONCE = 2;

const LISTINGS_HELD = 4;

const HELD_MS = 60_000;

interface Listing extends ListedItems {
  id: string;
  asked: string;
  unread: DeviceKind[];
}

interface HeldItems {
  listed: string;
  at: number;
  items: Promise<ItemWithPins[] | null>;
}

interface Place {
  listing: Listing;
  start: number;
}

@Injectable()
export class StoredItemsService {
  private readonly held: Listing[] = [];
  private readonly last = new Map<DeviceKind, HeldItems>();
  private listings = 0;

  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly choices: StorageChoicesService,
    private readonly order: ItemListingDomainService,
    private readonly removals: PendingRemovalsService,
    private readonly guard: RemovalGuardDomainService,
    private readonly moves: StorageMovesService,
    private readonly changes: StorageChangesService,
    private readonly tasks: TaskStorageSourceService,
    private readonly clock: ClockService,
  ) {}

  public async page(asked: ItemsAsked): Promise<ItemsPage> {
    const { listing, start } =
      this.placeOf(asked) ?? (await this.listedAgain(asked));
    const end = start + asked.limit;
    return {
      items: listing.items.slice(start, end),
      groups: listing.groups,
      total: listing.total,
      unread: listing.unread,
      next: end < listing.items.length ? `${listing.id}:${end}` : null,
    };
  }

  private placeOf({
    cursor,
    limit: _limit,
    ...order
  }: ItemsAsked): Place | null {
    const [id, start] = cursor?.split(":") ?? [];
    const listing = this.held.find(
      (one) => one.id === id && one.asked === JSON.stringify(order),
    );
    return listing === undefined ? null : { listing, start: Number(start) };
  }

  private async listedAgain({
    cursor,
    limit: _limit,
    ...order
  }: ItemsAsked): Promise<Place> {
    const wanted = this.kinds
      .all()
      .filter(
        ({ name }) => order.kinds.length === 0 || order.kinds.includes(name),
      );
    const listed = await inBatches(wanted, {
      size: LISTED_AT_ONCE,
      map: async (kind) => ({
        name: kind.name,
        items: await this.itemsOf(kind),
      }),
    });
    const items = listed.flatMap((kind) => kind.items ?? []);
    const unread = listed.flatMap((kind) =>
      kind.items === null ? [kind.name] : [],
    );
    this.listings += 1;
    const listing: Listing = {
      ...this.order.listed(items, order),
      id: String(this.listings),
      asked: JSON.stringify(order),
      unread,
    };
    this.held.push(listing);
    this.held.splice(0, this.held.length - LISTINGS_HELD);
    return { listing, start: Number(cursor?.split(":")[1] ?? 0) };
  }

  private itemsOf(kind: DeviceStoredKind): Promise<ItemWithPins[] | null> {
    const now = this.clock.now().getTime();
    const listed = this.changes.listed();
    const last = this.last.get(kind.name);
    if (last?.listed === listed && Math.abs(now - last.at) < HELD_MS) {
      return last.items;
    }
    const held: HeldItems = { listed, at: now, items: this.readItems(kind) };
    this.last.set(kind.name, held);
    const forget = (): void => {
      if (this.last.get(kind.name) === held) {
        this.last.delete(kind.name);
      }
    };
    held.items.then((items) => {
      if (items === null) {
        forget();
      }
    }, forget);
    return held.items;
  }

  private async readItems(
    kind: DeviceStoredKind,
  ): Promise<ItemWithPins[] | null> {
    const items = await this.kinds.itemsOf(kind);
    const placed = await this.moves.placed([kind.name], items ?? []);
    if (items === null && placed.length === 0) {
      return null;
    }
    const listed = await this.withPins(placed);
    return OF_WORKTREES.includes(kind.name) && listed.length > 0
      ? this.usedWithTheirTask(listed)
      : listed;
  }

  private async usedWithTheirTask(
    items: readonly ItemWithPins[],
  ): Promise<ItemWithPins[]> {
    const worktrees = (await this.tasks.source?.worktrees()) ?? [];
    const usedAt = new Map(
      worktrees.map(({ taskId, lastUsedAt }) => [taskId, lastUsedAt]),
    );
    return items.map((item) => ({
      ...item,
      lastUsedAt: usedAt.get(item.taskId ?? "") ?? item.lastUsedAt,
    }));
  }

  private async withPins(
    items: readonly (StoredItem | BrowsedItem)[],
  ): Promise<ItemWithPins[]> {
    const choices = await this.choices.read();
    const leaving = await this.removals.leavingDates();
    return items.map((item) => {
      const key = JSON.stringify([item.kind, item.id]);
      const pins = choices === null ? [] : this.guard.pinsOf(item, choices);
      const ownLeavesAt = "leavesAt" in item ? item.leavesAt : null;
      return {
        ...item,
        isKept:
          choices === null ||
          ("isKept" in item && item.isKept) ||
          pins.length > 0,
        pins,
        lastUsedAt: lastUsedAtOf(item),
        leavesAt: leaving.get(key) ?? ownLeavesAt,
      };
    });
  }
}

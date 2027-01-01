import { Injectable } from "@nestjs/common";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  lastUsedAtOf,
  type RoomLeft,
  type StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import {
  RemovalGuardDomainService,
  type RemovalFacts,
} from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { ItemRemovalService } from "@repo/core/modules/device-storage/services/item-removal/item-removal.service";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { ServerService } from "@repo/core/modules/server/server.service";

const MAKES_ROOM = [
  "caches",
  "member-documents",
] as const satisfies readonly DeviceKind[];

const NEAR_THE_LIMIT = 0.9;

function usedAt(item: StoredItem): number {
  return lastUsedAtOf(item) ?? 0;
}

@Injectable()
export class StorageLimitService {
  private isRoomExhausted = false;

  public constructor(
    private readonly choices: StorageChoicesService,
    private readonly sizes: StorageOverviewService,
    private readonly kinds: StoredKindsService,
    private readonly items: ItemRemovalService,
    private readonly shown: StorageChangesService,
    private readonly guard: RemovalGuardDomainService,
    private readonly server: ServerService,
  ) {}

  public async keepsMore(): Promise<boolean> {
    const stopsAt = await this.stopsAt();
    return stopsAt === null || this.sizes.measuredBytes() < stopsAt;
  }

  public async roomLeft(kind: DeviceKind): Promise<RoomLeft | null> {
    const stopsAt = await this.stopsAt();
    return stopsAt === null ? null : this.sizes.roomUnder(stopsAt, kind);
  }

  public async isStuck(): Promise<boolean> {
    if (!this.isRoomExhausted) {
      return false;
    }
    const choices = await this.choices.read();
    return (
      choices?.atLimit === "make-room" &&
      choices.maxBytes !== null &&
      this.sizes.measuredBytes() > choices.maxBytes
    );
  }

  public async makeRoom(): Promise<void> {
    if ((await this.choices.read())?.maxBytes === null) {
      return;
    }
    await this.sizes.measureShort(() => this.mayAct());
    const choices = await this.choices.read();
    if (choices?.atLimit !== "make-room" || choices.maxBytes === null) {
      return;
    }
    const measured = this.sizes.measuredBytes();
    const over = measured - choices.maxBytes;
    const isShort =
      over > 0 && (await this.removeUnused(measured, over)) < over;
    const isExhausted =
      isShort && (await this.unusedLongestFirst()).length === 0;
    if (isExhausted !== this.isRoomExhausted) {
      this.isRoomExhausted = isExhausted;
      this.shown.changed("overview");
    }
  }

  private async mayAct(): Promise<boolean> {
    const choices = await this.choices.read();
    if (typeof choices?.maxBytes !== "number") {
      return false;
    }
    const share = this.sizes.measuredBytes() / choices.maxBytes;
    if (share < NEAR_THE_LIMIT) {
      return false;
    }
    return (
      choices.atLimit === "stop" || (await this.unusedLongestFirst()).length > 0
    );
  }

  private async stopsAt(): Promise<number | null> {
    const choices = await this.choices.read();
    return choices?.atLimit === "stop" ? choices.maxBytes : null;
  }

  private async removeUnused(measured: number, over: number): Promise<number> {
    let removed = 0;
    const leaving = new Map<string, number>();
    const wanted = new Map<DeviceKind, Set<string>>();
    let left = over;
    for (const item of await this.unusedLongestFirst()) {
      if (left <= 0) {
        break;
      }
      const ids = wanted.get(item.kind) ?? new Set<string>();
      ids.add(item.id);
      wanted.set(item.kind, ids);
      left -= item.bytes;
    }
    for (const [kind, ids] of wanted) {
      const { bytes } = await this.items.remove({
        kind,
        pick: (items, facts) =>
          items.filter(
            (item) => ids.has(item.id) && this.mayMakeRoom(item, facts),
          ),
        isAsked: async (item) => {
          const others = [...leaving]
            .filter(([id]) => id !== item?.id)
            .reduce((sum, [, size]) => sum + size, 0);
          const isAsked =
            (await this.isOver(measured - removed - others)) &&
            (item === null || (await this.canComeBack(item)));
          if (isAsked && item !== null) {
            leaving.set(item.id, item.bytes);
          }
          return isAsked;
        },
      });
      removed += bytes;
      leaving.clear();
    }
    return removed;
  }

  private async unusedLongestFirst(): Promise<StoredItem[]> {
    const found: StoredItem[] = [];
    for (const name of MAKES_ROOM) {
      const kind = this.kinds.named(name);
      const items = kind?.remove ? await this.kinds.itemsOf(kind) : null;
      const facts = items && (await this.items.factsOf(items));
      if (items === null || facts === null) {
        continue;
      }
      for (const item of items) {
        if (this.mayMakeRoom(item, facts) && (await this.canComeBack(item))) {
          found.push(item);
        }
      }
    }
    return found.toSorted((one, other) => usedAt(one) - usedAt(other));
  }

  private mayMakeRoom(item: StoredItem, facts: RemovalFacts): boolean {
    return item.comesBack !== "no" && this.guard.mayLeave(item, facts);
  }

  private async isOver(bytes: number): Promise<boolean> {
    const choices = await this.choices.read();
    return (
      choices?.atLimit === "make-room" &&
      choices.maxBytes !== null &&
      bytes > choices.maxBytes
    );
  }

  private async canComeBack({
    comesBack,
    organisationId,
  }: StoredItem): Promise<boolean> {
    return (
      comesBack !== "server" ||
      (organisationId !== null &&
        (await this.server.connection(organisationId))?.link === "reachable")
    );
  }
}

import { Inject, Injectable } from "@nestjs/common";
import {
  PENDING_REMOVAL_REPOSITORY,
  type PendingRemovalRepositoryPort,
} from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository.port";
import type {
  DeviceKind,
  StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  LatestEventsSource,
  StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type { PendingRemovalAggregate } from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";
import type { LeavingItem } from "@repo/core/modules/device-storage/domain/services/keep-rule/keep-rule.domain-service";
import { RemovalGuardDomainService } from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import type { ChangedChoices } from "@repo/core/modules/device-storage/domain/services/removal-undo/removal-undo.domain-service";
import {
  type EventsRule,
  StorageChoicesDomainService,
} from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type { DeviceStorageChoices } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { RemovalHoldsService } from "@repo/core/modules/device-storage/services/removal-holds/removal-holds.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";

export type EventsBound =
  | ((EventsRule | { type: "held" }) & { pinned: readonly string[] })
  | { type: "unreadable" };

const KIND = "session-events";

@Injectable()
export class LatestEventsService {
  private source: LatestEventsSource | null = null;

  public constructor(
    @Inject(PENDING_REMOVAL_REPOSITORY)
    private readonly removals: PendingRemovalRepositoryPort,
    private readonly choices: StorageChoicesService,
    private readonly chosen: StorageChoicesDomainService,
    private readonly guard: RemovalGuardDomainService,
    private readonly kinds: StoredKindsService,
    private readonly holds: RemovalHoldsService,
  ) {}

  public readWith(source: LatestEventsSource): void {
    this.source = source;
  }

  public async bound(): Promise<EventsBound> {
    const choices = await this.choices.read();
    if (choices === null) {
      return { type: "unreadable" };
    }
    const rule = this.chosen.eventsRuleIn(choices);
    const pinned = choices.pinned.flatMap(({ kind, id }) =>
      kind === KIND ? [id] : [],
    );
    const isHeld =
      rule.type === "latest" &&
      (await this.removals.findAll()).some(({ kind }) => kind === KIND);
    return isHeld ? { type: "held", pinned } : { ...rule, pinned };
  }

  public async beyond(
    choices: DeviceStorageChoices,
  ): Promise<StoredItem[] | null> {
    const shares = await this.source?.sharesBeyondLatest();
    const items = await this.listedNow();
    const listed = new Set(items?.map(({ id }) => id));
    if (
      shares === undefined ||
      items === null ||
      [...shares.keys()].some((id) => !listed.has(id))
    ) {
      return null;
    }
    return items
      .filter(
        (item) => shares.has(item.id) && !this.guard.isKept(item, choices),
      )
      .map((item) => ({
        ...item,
        bytes: Math.round(item.bytes * (shares.get(item.id) ?? 0)),
      }));
  }

  public isBound(kind: DeviceKind, choices: DeviceStorageChoices): boolean {
    return kind === KIND && this.chosen.eventsRuleIn(choices).type === "latest";
  }

  public async leaving(
    held: readonly PendingRemovalAggregate[],
    choices: DeviceStorageChoices,
  ): Promise<LeavingItem[] | null> {
    const last = held.at(-1) ?? null;
    if (last === null) {
      return [];
    }
    const beyond = await this.beyond(choices);
    if (beyond === null) {
      return null;
    }
    for (const earlier of held.slice(0, -1)) {
      await this.removals.delete(earlier);
    }
    return beyond.map((item) => ({ item, scope: last.scope }));
  }

  public isBack({ before, after }: ChangedChoices): boolean {
    return before === null || this.chosen.isBackToLatest({ before, after });
  }

  public hold(choices: ChangedChoices, scope: StorageScope): Promise<string> {
    return this.holds.hold(choices, { kind: KIND, scope, held: null });
  }

  private async listedNow(): Promise<StoredItem[] | null> {
    const stored = this.kinds.named(KIND);
    await stored?.measure();
    return stored && this.kinds.itemsOf(stored);
  }
}

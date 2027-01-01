import { Injectable } from "@nestjs/common";
import {
  DEFAULT_SCOPE,
  type DeviceKind,
  scopeOf,
  type StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type { StoredItem } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import {
  RemovalGuardDomainService,
  type RemovalFacts,
} from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type {
  DeviceStorageChoices,
  KeepRules,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";

export const RULED_KINDS = [
  "run-code",
  "uncommitted-files",
  "session-events",
  "load",
  "backups",
] as const satisfies readonly DeviceKind[];

export type RuledKind = (typeof RULED_KINDS)[number];

export const DAY_MS = 86_400_000;

const DEVICE_WIDE: ReadonlySet<DeviceKind> = new Set(["load", "backups"]);

export interface LeavingItem {
  item: StoredItem;
  scope: StorageScope;
}

function isOlder(
  at: number | null,
  { days, now }: { days: number | null; now: number },
): boolean {
  return days !== null && at !== null && at + days * DAY_MS <= now;
}

export function isRuled(kind: string): kind is RuledKind {
  return RULED_KINDS.some((ruled) => ruled === kind);
}

@Injectable()
export class KeepRuleDomainService {
  public constructor(
    private readonly choices: StorageChoicesDomainService,
    private readonly guard: RemovalGuardDomainService,
  ) {}

  public concerned(
    choices: DeviceStorageChoices,
    waiting: readonly { kind: DeviceKind; isShown: boolean }[],
  ): RuledKind[] {
    return RULED_KINDS.filter((kind) => {
      const rows = waiting.filter((removal) => removal.kind === kind);
      return kind === "load"
        ? rows.some(({ isShown }) => !isShown)
        : rows.length > 0 || this.choices.isRuled(kind, choices);
    });
  }

  public leaving(
    items: readonly StoredItem[],
    facts: RemovalFacts,
  ): LeavingItem[] {
    const newest = this.newestFirst(
      items.filter(({ kind }) => kind === "backups"),
    );
    return items.flatMap((item) => {
      const place = this.placeOf(item);
      const isOver = this.isOver(item, {
        keep: this.choices.keepIn(facts.choices, place),
        now: facts.now,
        rank: newest.get(item.id) ?? null,
      });
      return isOver && this.guard.mayLeave(item, facts)
        ? [{ item, scope: this.decidingScope(facts.choices, item) }]
        : [];
    });
  }

  public newestFirst(items: readonly StoredItem[]): Map<string, number> {
    return new Map(
      items
        .flatMap(({ id, writtenAt }) =>
          writtenAt === null ? [] : [{ id, writtenAt }],
        )
        .toSorted(
          (one, other) =>
            other.writtenAt - one.writtenAt || other.id.localeCompare(one.id),
        )
        .map(({ id }, rank) => [id, rank]),
    );
  }

  private decidingScope(
    choices: DeviceStorageChoices,
    item: StoredItem,
  ): StorageScope {
    const place = this.placeOf(item);
    const { keep } = this.choices.chosenIn(choices, place);
    return isRuled(item.kind) && keep[item.kind] !== undefined
      ? place
      : DEFAULT_SCOPE;
  }

  private placeOf({
    kind,
    isPersonal,
    organisationId,
  }: StoredItem): StorageScope {
    return DEVICE_WIDE.has(kind) || (organisationId === null && !isPersonal)
      ? DEFAULT_SCOPE
      : scopeOf(isPersonal ? null : organisationId);
  }

  private isOver(
    { kind, archivedAt, writtenAt }: StoredItem,
    { keep, now, rank }: { keep: KeepRules; now: number; rank: number | null },
  ): boolean {
    if (kind === "run-code" || kind === "uncommitted-files") {
      return isOlder(archivedAt, { days: keep[kind], now });
    }
    if (kind === "session-events" || kind === "load") {
      return isOlder(writtenAt, { days: keep[kind], now });
    }
    return kind === "backups" && rank !== null && rank >= keep.backups;
  }
}

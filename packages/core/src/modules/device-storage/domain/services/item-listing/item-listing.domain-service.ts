import { Injectable } from "@nestjs/common";
import {
  DEFAULT_SCOPE,
  FAMILY_OF,
  PERSONAL_SCOPE,
  scopeOf,
  type StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  type ItemWithPins,
  type ItemGroup,
  type ItemGrouping,
  type ItemsAsked,
  type StoredPlace,
  type StoredSize,
  sizeOf,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

type Comparison = (one: ItemWithPins, other: ItemWithPins) => number;

export type ItemOrder = Omit<ItemsAsked, "cursor" | "limit">;

export interface ListedItems {
  items: ItemWithPins[];
  groups: ItemGroup[];
  total: StoredSize;
}

const NO_GROUP = "";

const UNNAMED_MEMBER = "unnamed-member";

const { compare: inOrder } = new Intl.Collator();

const SORTS: Record<ItemsAsked["sort"], Comparison> = {
  size: (one, other) => other.bytes - one.bytes,
  name: (one, other) => inOrder(one.name, other.name),
  archived: (one, other) =>
    (one.archivedAt ?? Number.MAX_SAFE_INTEGER) -
    (other.archivedAt ?? Number.MAX_SAFE_INTEGER),
  used: (one, other) => (one.lastUsedAt ?? 0) - (other.lastUsedAt ?? 0),
};

const GROUPS: Record<
  ItemGrouping,
  (item: ItemWithPins) => { key: string; name: string | null }
> = {
  none: () => ({ key: NO_GROUP, name: null }),
  kind: ({ kind }) => ({ key: kind, name: kind }),
  task: ({ taskId, taskTitle }) => ({
    key: taskId ?? NO_GROUP,
    name: taskTitle,
  }),
  person: ({ kind, person }) => ({
    key: person ?? (FAMILY_OF[kind] === "members" ? UNNAMED_MEMBER : NO_GROUP),
    name: person,
  }),
  repository: ({ repository }) => ({
    key: repository ?? NO_GROUP,
    name: repository,
  }),
  organisation: ({ organisationId, isPersonal }) => ({
    key:
      organisationId !== null || isPersonal
        ? scopeOf(organisationId)
        : NO_GROUP,
    name: null,
  }),
};

function tieBreak(one: ItemWithPins, other: ItemWithPins): number {
  return (
    inOrder(one.kind, other.kind) ||
    inOrder(one.name, other.name) ||
    inOrder(one.id, other.id)
  );
}

function isIn(item: ItemWithPins, scope: StorageScope): boolean {
  if (scope === DEFAULT_SCOPE) {
    return true;
  }
  return scope === PERSONAL_SCOPE
    ? item.isPersonal
    : item.organisationId === scope;
}

function isAt(item: ItemWithPins, place: StoredPlace | null): boolean {
  if (place === null) {
    return true;
  }
  return place === "here" ? item.where !== "server" : item.where === place;
}

@Injectable()
export class ItemListingDomainService {
  public listed(
    items: readonly ItemWithPins[],
    { scope, where, search, searchKinds, sort, groupBy }: ItemOrder,
  ): ListedItems {
    const words = search.trim().toLowerCase();
    const found = items.filter(
      (item) =>
        isIn(item, scope) &&
        isAt(item, where) &&
        (searchKinds.includes(item.kind) || this.isNamed(item, words)),
    );
    const members = Map.groupBy(found, (item) => GROUPS[groupBy](item).key);
    const groups = [...members]
      .map(([key, held]) => ({
        key,
        name: held
          .map((item) => GROUPS[groupBy](item).name)
          .find((name) => name !== null),
        held: held.toSorted(
          (one, other) => SORTS[sort](one, other) || tieBreak(one, other),
        ),
        ...sizeOf(held),
      }))
      .toSorted(
        (one, other) => other.bytes - one.bytes || inOrder(one.key, other.key),
      );
    return {
      items: groups.flatMap(({ held }) => held),
      groups:
        groupBy === "none"
          ? []
          : groups.map(({ key, name, bytes, count }) => ({
              key,
              name: name ?? null,
              bytes,
              count,
            })),
      total: sizeOf(found),
    };
  }

  private isNamed(item: ItemWithPins, words: string): boolean {
    return (
      words === "" ||
      [item.name, item.taskTitle, item.person, item.repository].some(
        (text) => text?.toLowerCase().includes(words) === true,
      )
    );
  }
}

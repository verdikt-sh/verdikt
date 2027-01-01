import type { DeviceKind } from "@repo/sdk";
import {
  type SearchSchemaInput,
  stripSearchParams,
} from "@tanstack/react-router";

const PLACES = ["here", "server", "all"] as const;

const GROUPINGS = [
  "kind",
  "task",
  "person",
  "repository",
  "organisation",
] as const;

const SORTS = ["size", "used"] as const;

const LINKED_KINDS = ["conversations"] as const satisfies readonly DeviceKind[];

const SEARCH_LENGTH = 200;

export type BrowsePlace = (typeof PLACES)[number];

export type BrowseGrouping = (typeof GROUPINGS)[number];

export type BrowseSort = (typeof SORTS)[number];

export type StorageSearch = { scope: string };

export type BrowseSearch = StorageSearch & {
  q: string;
  where: BrowsePlace;
  group: BrowseGrouping;
  sort: BrowseSort;
  select: "none" | "all";
  kind: DeviceKind | null;
};

export const DEFAULT_SCOPE = "default";

const STORAGE_DEFAULTS: StorageSearch = { scope: DEFAULT_SCOPE };

const BROWSE_DEFAULTS: BrowseSearch = {
  ...STORAGE_DEFAULTS,
  q: "",
  where: "here",
  group: "kind",
  sort: "size",
  select: "none",
  kind: null,
};

export const storageSearchMiddlewares = [
  stripSearchParams<StorageSearch>(STORAGE_DEFAULTS),
];

export const browseSearchMiddlewares = [
  stripSearchParams<BrowseSearch>(BROWSE_DEFAULTS),
];

function scopeIn(scope: unknown): string {
  return typeof scope === "string" && scope !== ""
    ? scope
    : STORAGE_DEFAULTS.scope;
}

export function validateStorageSearch(
  search: Partial<StorageSearch> & SearchSchemaInput,
): StorageSearch {
  return { scope: scopeIn(search.scope) };
}

export function validateBrowseSearch(
  search: Partial<BrowseSearch> & SearchSchemaInput,
): BrowseSearch {
  return {
    scope: scopeIn(search.scope),
    q: typeof search.q === "string" ? search.q.slice(0, SEARCH_LENGTH) : "",
    where: PLACES.find((place) => place === search.where) ?? "here",
    group: GROUPINGS.find((grouping) => grouping === search.group) ?? "kind",
    sort: SORTS.find((sort) => sort === search.sort) ?? "size",
    select: search.select === "all" ? "all" : "none",
    kind: LINKED_KINDS.find((kind) => kind === search.kind) ?? null,
  };
}

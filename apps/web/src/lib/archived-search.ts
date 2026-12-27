import {
  type SearchSchemaInput,
  stripSearchParams,
} from "@tanstack/react-router";

const ARCHIVED_KINDS = [
  "tasks",
  "automations",
  "runs",
  "conversations",
  "sessions",
] as const;

const SEARCH_LENGTH = 200;

export type ArchivedKind = (typeof ARCHIVED_KINDS)[number];
export type ArchivedFilter = "all" | ArchivedKind;
export type ArchivedSearch = { aq: string; show: ArchivedFilter };

export const archivedSearchMiddlewares = [
  stripSearchParams<ArchivedSearch>({ aq: "", show: "all" }),
];

export function validateArchivedSearch(
  search: Partial<ArchivedSearch> & SearchSchemaInput,
): ArchivedSearch {
  return {
    aq: typeof search.aq === "string" ? search.aq.slice(0, SEARCH_LENGTH) : "",
    show: ARCHIVED_KINDS.find((kind) => kind === search.show) ?? "all",
  };
}

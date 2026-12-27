import {
  retainSearchParams,
  type SearchSchemaInput,
} from "@tanstack/react-router";

export type ArchivedOrigin = { from?: "automation" };

export const archivedOriginMiddlewares = [
  retainSearchParams<ArchivedOrigin>(["from"]),
];

export function validateArchivedOrigin(
  search: ArchivedOrigin & SearchSchemaInput,
): ArchivedOrigin {
  return search.from === "automation" ? { from: "automation" } : {};
}

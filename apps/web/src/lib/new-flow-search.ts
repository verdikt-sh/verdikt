import type { SearchSchemaInput } from "@tanstack/react-router";

export type NewFlowSearch = { repo?: string };

export function validateNewFlowSearch(
  search: NewFlowSearch & SearchSchemaInput,
): NewFlowSearch {
  const { repo } = search;
  return typeof repo === "string" && repo !== "" ? { repo } : {};
}

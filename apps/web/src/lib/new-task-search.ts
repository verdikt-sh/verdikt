import {
  type SearchSchemaInput,
  stripSearchParams,
} from "@tanstack/react-router";

export type NewTaskSearch = { flow: string; pick: string };

export const NO_FLOW = "none";

export const newTaskSearchMiddlewares = [
  stripSearchParams<NewTaskSearch>({ flow: "", pick: "" }),
];

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function validateNewTaskSearch(
  search: Partial<NewTaskSearch> & SearchSchemaInput,
): NewTaskSearch {
  return { flow: textOf(search.flow), pick: textOf(search.pick) };
}

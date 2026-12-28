import type { LaunchFrom } from "@repo/sdk";
import {
  type SearchSchemaInput,
  stripSearchParams,
} from "@tanstack/react-router";

export type NewTaskSearch = {
  flow: string;
  pick: string;
  from: LaunchFrom;
  repo: string;
  like: string;
};

export const NO_FLOW = "none";

export const NO_FLOW_NAME = "No flow";

export const NO_FLOW_SUMMARY = "A plain session with your agent.";

export const PLAIN_SESSION =
  "A plain session: just you and your agent, no steps.";

export const newTaskSearchMiddlewares = [
  stripSearchParams<NewTaskSearch>({
    flow: "",
    pick: "",
    from: "base",
    repo: "",
    like: "",
  }),
];

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function validateNewTaskSearch(
  search: Partial<NewTaskSearch> & SearchSchemaInput,
): NewTaskSearch {
  return {
    flow: textOf(search.flow),
    pick: textOf(search.pick),
    from: search.from === "local" ? "local" : "base",
    repo: textOf(search.repo),
    like: textOf(search.like),
  };
}

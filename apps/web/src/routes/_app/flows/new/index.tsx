import {
  createFileRoute,
  type SearchSchemaInput,
} from "@tanstack/react-router";

type NewFlowSearch = { repo?: string };

function validateNewFlowSearch(
  search: NewFlowSearch & SearchSchemaInput,
): NewFlowSearch {
  const { repo } = search;
  return typeof repo === "string" && repo !== "" ? { repo } : {};
}

export const Route = createFileRoute("/_app/flows/new/")({
  staticData: { rightPanel: false },
  validateSearch: validateNewFlowSearch,
});

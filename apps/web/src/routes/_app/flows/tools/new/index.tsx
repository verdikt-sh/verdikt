import {
  createFileRoute,
  type SearchSchemaInput,
} from "@tanstack/react-router";

type NewToolSearch = { where?: "personal"; repo?: string };

function validateNewToolSearch(
  search: NewToolSearch & SearchSchemaInput,
): NewToolSearch {
  const { where, repo } = search;
  return {
    ...(where === "personal" ? { where } : {}),
    ...(typeof repo === "string" && repo !== "" ? { repo } : {}),
  };
}

export const Route = createFileRoute("/_app/flows/tools/new/")({
  staticData: { rightPanel: false },
  validateSearch: validateNewToolSearch,
});

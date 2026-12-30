import {
  createFileRoute,
  type SearchSchemaInput,
} from "@tanstack/react-router";

type NewToolSearch = {
  where?: "personal";
  repo?: string;
  notifier?: true;
};

function validateNewToolSearch(
  search: NewToolSearch & SearchSchemaInput,
): NewToolSearch {
  const { where, repo, notifier } = search;
  return {
    ...(where === "personal" ? { where } : {}),
    ...(typeof repo === "string" && repo !== "" ? { repo } : {}),
    ...(notifier === true ? { notifier } : {}),
  };
}

export const Route = createFileRoute("/_app/flows/tools/new/")({
  staticData: { rightPanel: false },
  validateSearch: validateNewToolSearch,
});

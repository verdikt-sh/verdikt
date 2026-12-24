import { createFileRoute } from "@tanstack/react-router";

type FlowEditSearch = { conversation?: string };

function validateFlowEditSearch(
  search: Record<string, unknown>,
): FlowEditSearch {
  const { conversation } = search;
  return typeof conversation === "string" && conversation !== ""
    ? { conversation }
    : {};
}

export const Route = createFileRoute("/_app/flows/$flowId_/edit")({
  staticData: { rightPanel: false },
  validateSearch: validateFlowEditSearch,
});

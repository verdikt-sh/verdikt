import { createFileRoute } from "@tanstack/react-router";

import { validateNewFlowSearch } from "~/lib/new-flow-search";

export const Route = createFileRoute("/_app/flows/new/")({
  staticData: { rightPanel: false },
  validateSearch: validateNewFlowSearch,
});

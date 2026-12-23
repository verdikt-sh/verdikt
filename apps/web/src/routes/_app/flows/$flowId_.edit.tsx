import { createFileRoute } from "@tanstack/react-router";

import { validateFlowEditSearch } from "~/lib/flow-edit-search";

export const Route = createFileRoute("/_app/flows/$flowId_/edit")({
  staticData: { rightPanel: false },
  validateSearch: validateFlowEditSearch,
});

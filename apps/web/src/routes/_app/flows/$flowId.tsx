import { createFileRoute } from "@tanstack/react-router";

import { flowStartOf, validateFlowSearch } from "~/lib/flow-search";
import { flowQuery } from "~/lib/host-queries";

export const Route = createFileRoute("/_app/flows/$flowId")({
  validateSearch: validateFlowSearch,
  loaderDeps: ({ search: { startRef } }) => ({ startRef }),
  loader: ({ context, params, deps }) => {
    void context.queryClient
      .query(flowQuery(params.flowId, { start: flowStartOf(deps) }))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});

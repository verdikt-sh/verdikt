import { createFileRoute } from "@tanstack/react-router";

import { flowQuery } from "~/lib/host-queries";

export const Route = createFileRoute("/_app/flows/$flowId")({
  loader: ({ context, params }) => {
    void context.queryClient.query(flowQuery(params.flowId)).catch(() => null);
  },
  staticData: { rightPanel: false },
});

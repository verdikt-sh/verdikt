import { createFileRoute } from "@tanstack/react-router";

import { flowGroupsQuery } from "~/lib/host-queries";

export const Route = createFileRoute("/_app/flows/")({
  loader: ({ context }) => {
    void context.queryClient.query(flowGroupsQuery()).catch(() => null);
  },
  staticData: { rightPanel: false },
});

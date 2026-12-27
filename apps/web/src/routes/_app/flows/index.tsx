import { createFileRoute } from "@tanstack/react-router";

import { flowGroupsQuery } from "~/lib/host-queries";
import { toolGroupsQuery } from "~/lib/tool-queries";

export const Route = createFileRoute("/_app/flows/")({
  loader: ({ context }) => {
    void context.queryClient.query(flowGroupsQuery()).catch(() => null);
    void context.queryClient.query(toolGroupsQuery()).catch(() => null);
  },
  staticData: { rightPanel: false },
});

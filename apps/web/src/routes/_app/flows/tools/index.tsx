import { createFileRoute } from "@tanstack/react-router";

import { flowGroupsQuery } from "~/lib/host-queries";
import { lastToolCallsQuery, toolGroupsQuery } from "~/lib/tool-queries";

export const Route = createFileRoute("/_app/flows/tools/")({
  loader: ({ context }) => {
    void context.queryClient.query(toolGroupsQuery()).catch(() => null);
    void context.queryClient.query(lastToolCallsQuery()).catch(() => null);
    void context.queryClient.query(flowGroupsQuery()).catch(() => null);
  },
  staticData: { rightPanel: false },
});

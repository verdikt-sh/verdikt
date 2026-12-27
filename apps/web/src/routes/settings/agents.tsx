import { createFileRoute } from "@tanstack/react-router";

import {
  accountSignInsReadQuery,
  agentAccountsQuery,
} from "~/lib/agent-accounts-query";
import {
  agentInstructionQuery,
  sessionAdditionsQuery,
} from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";

export const Route = createFileRoute("/settings/agents")({
  loader: ({ context }) => {
    void context.queryClient.query(accountSignInsReadQuery()).catch(() => null);
    return Promise.all([
      loadQuery(context.queryClient, agentAccountsQuery()).catch(() => null),
      loadQuery(context.queryClient, {
        ...agentInstructionQuery(),
        staleTime: "static",
      }),
      loadQuery(context.queryClient, {
        ...sessionAdditionsQuery(),
        staleTime: "static",
      }),
    ]);
  },
});

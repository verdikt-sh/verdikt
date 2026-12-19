import { createFileRoute } from "@tanstack/react-router";

import {
  agentInstructionQuery,
  sessionAdditionsQuery,
} from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";

export const Route = createFileRoute("/settings/agents")({
  loader: ({ context }) =>
    Promise.all([
      loadQuery(context.queryClient, {
        ...agentInstructionQuery(),
        staleTime: "static",
      }),
      loadQuery(context.queryClient, {
        ...sessionAdditionsQuery(),
        staleTime: "static",
      }),
    ]),
});

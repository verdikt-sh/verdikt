import { createFileRoute } from "@tanstack/react-router";

import { openInQuery } from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";

export const Route = createFileRoute("/settings/open-in")({
  loader: ({ context }) =>
    loadQuery(context.queryClient, { ...openInQuery(), staleTime: 0 }),
});

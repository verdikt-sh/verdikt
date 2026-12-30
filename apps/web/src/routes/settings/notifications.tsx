import { createFileRoute } from "@tanstack/react-router";

import { loadQuery } from "~/lib/load-query";
import { notificationPlacesQuery } from "~/lib/notification-queries";

export const Route = createFileRoute("/settings/notifications")({
  loader: ({ context }) =>
    loadQuery(context.queryClient, {
      ...notificationPlacesQuery(),
      staleTime: "static",
    }).catch(() => null),
});

import { createFileRoute } from "@tanstack/react-router";

import { repoListQuery, secretsQuery } from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";
import {
  notificationPlacesQuery,
  sentNotificationsQuery,
} from "~/lib/notification-queries";
import { toolQuery } from "~/lib/tool-queries";

export const Route = createFileRoute("/settings/notifications_/tools/$")({
  loader: ({ context: { queryClient }, params: { _splat: name = "" } }) => {
    void Promise.all([
      queryClient.query(sentNotificationsQuery(name)),
      queryClient.query(toolQuery({ repoId: null, name })),
      queryClient.query(repoListQuery()),
      queryClient.query(secretsQuery()),
    ]).catch(() => null);
    return loadQuery(queryClient, {
      ...notificationPlacesQuery(),
      staleTime: "static",
    }).catch(() => null);
  },
});

import { createFileRoute } from "@tanstack/react-router";

import { storageOverviewQuery } from "~/lib/device-storage-queries";
import { loadQuery } from "~/lib/load-query";
import { storageChoicesQuery } from "~/lib/storage-choices-query";
import {
  storageSearchMiddlewares,
  validateStorageSearch,
} from "~/lib/storage-search";

export const Route = createFileRoute("/settings/storage")({
  validateSearch: validateStorageSearch,
  search: { middlewares: storageSearchMiddlewares },
  loader: ({ context: { queryClient } }) => {
    void queryClient
      .query({ ...storageOverviewQuery(), staleTime: "static" })
      .catch(() => null);
    return loadQuery(queryClient, {
      ...storageChoicesQuery(),
      staleTime: "static",
    }).catch(() => null);
  },
});

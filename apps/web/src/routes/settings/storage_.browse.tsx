import { createFileRoute } from "@tanstack/react-router";

import {
  browseSearchMiddlewares,
  validateBrowseSearch,
} from "~/lib/storage-search";

export const Route = createFileRoute("/settings/storage_/browse")({
  validateSearch: validateBrowseSearch,
  search: { middlewares: browseSearchMiddlewares },
});

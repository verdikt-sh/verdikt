import { createFileRoute } from "@tanstack/react-router";

import {
  archivedSearchMiddlewares,
  validateArchivedSearch,
} from "~/lib/archived-search";

export const Route = createFileRoute("/_app/archived/")({
  validateSearch: validateArchivedSearch,
  search: { middlewares: archivedSearchMiddlewares },
  staticData: { rightPanel: false },
});

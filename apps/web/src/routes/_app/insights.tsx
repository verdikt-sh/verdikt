import { createFileRoute } from "@tanstack/react-router";

import {
  insightsSearchMiddlewares,
  validateInsightsSearch,
} from "~/lib/insights-search";

export const Route = createFileRoute("/_app/insights")({
  validateSearch: validateInsightsSearch,
  search: { middlewares: insightsSearchMiddlewares },
  staticData: { rightPanel: false },
});

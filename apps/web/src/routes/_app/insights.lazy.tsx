import { createLazyFileRoute } from "@tanstack/react-router";

import { InsightsContainer } from "~/features/insights/insights.container";

export const Route = createLazyFileRoute("/_app/insights")({
  component: InsightsContainer,
});

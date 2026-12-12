import { createLazyFileRoute } from "@tanstack/react-router";

import { ReportsContainer } from "~/features/settings/reports.container";

export const Route = createLazyFileRoute("/settings/reports")({
  component: ReportsContainer,
});

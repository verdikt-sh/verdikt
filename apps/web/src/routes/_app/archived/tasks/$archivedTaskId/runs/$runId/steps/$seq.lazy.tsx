import { createLazyFileRoute } from "@tanstack/react-router";

import { ArchivedStepContainer } from "~/features/task-work/archived-step.container";

export const Route = createLazyFileRoute(
  "/_app/archived/tasks/$archivedTaskId/runs/$runId/steps/$seq",
)({
  component: ArchivedStepContainer,
});

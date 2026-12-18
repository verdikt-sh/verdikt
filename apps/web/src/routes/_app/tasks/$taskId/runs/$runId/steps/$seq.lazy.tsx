import { createLazyFileRoute } from "@tanstack/react-router";

import { StepWorkContainer } from "~/features/task-work/step-work.container";

export const Route = createLazyFileRoute(
  "/_app/tasks/$taskId/runs/$runId/steps/$seq",
)({
  component: StepWorkContainer,
});

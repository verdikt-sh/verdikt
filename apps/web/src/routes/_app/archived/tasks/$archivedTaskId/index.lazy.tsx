import { createLazyFileRoute } from "@tanstack/react-router";

import { ArchivedTaskContainer } from "~/features/task-view/archived-task.container";

export const Route = createLazyFileRoute(
  "/_app/archived/tasks/$archivedTaskId/",
)({
  component: ArchivedTaskContainer,
});

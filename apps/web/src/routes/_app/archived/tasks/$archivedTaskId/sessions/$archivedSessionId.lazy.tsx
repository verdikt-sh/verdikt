import { createLazyFileRoute } from "@tanstack/react-router";

import { ArchivedTaskSessionContainer } from "~/features/archived/archived-task-session.container";

export const Route = createLazyFileRoute(
  "/_app/archived/tasks/$archivedTaskId/sessions/$archivedSessionId",
)({
  component: ArchivedTaskSessionContainer,
});

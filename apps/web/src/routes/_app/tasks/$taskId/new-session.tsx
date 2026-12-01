import { createFileRoute } from "@tanstack/react-router";

import { leavePutDownTask } from "~/lib/put-down-task";

export const Route = createFileRoute("/_app/tasks/$taskId/new-session")({
  staticData: { rightPanel: false },
  beforeLoad: ({ context, params }) => leavePutDownTask({ context, params }),
});

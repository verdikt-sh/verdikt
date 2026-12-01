import { createFileRoute } from "@tanstack/react-router";

import { leaveTaskWithoutNewSession } from "~/lib/put-down-task";

export const Route = createFileRoute("/_app/tasks/$taskId/new-session")({
  staticData: { rightPanel: false },
  beforeLoad: ({ context, params }) =>
    leaveTaskWithoutNewSession({ context, params }),
});

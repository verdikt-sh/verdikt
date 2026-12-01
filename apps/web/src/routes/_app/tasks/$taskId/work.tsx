import { createFileRoute } from "@tanstack/react-router";

import { worktreePresenceQuery } from "~/lib/host-queries";
import { leavePutDownTask } from "~/lib/put-down-task";

export const Route = createFileRoute("/_app/tasks/$taskId/work")({
  beforeLoad: ({ context, params }) => leavePutDownTask({ context, params }),
  loader: ({ context, params }) => {
    void context.queryClient
      .query(worktreePresenceQuery(params.taskId))
      .catch(() => null);
  },
});

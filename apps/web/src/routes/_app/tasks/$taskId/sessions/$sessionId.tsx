import { createFileRoute } from "@tanstack/react-router";

import { leftConflictQuery, worktreePresenceQuery } from "~/lib/host-queries";
import { leavePutDownTask } from "~/lib/put-down-task";

type SessionSearch = { phase?: number };

function validateSessionSearch(search: Record<string, unknown>): SessionSearch {
  const { phase } = search;
  return typeof phase === "number" && Number.isInteger(phase) && phase >= 0
    ? { phase }
    : {};
}

export const Route = createFileRoute("/_app/tasks/$taskId/sessions/$sessionId")(
  {
    validateSearch: validateSessionSearch,
    beforeLoad: ({ context, params }) => leavePutDownTask({ context, params }),
    loader: ({ context, params }) => {
      void context.queryClient
        .query(worktreePresenceQuery(params.taskId))
        .catch(() => null);
      void context.queryClient
        .query(leftConflictQuery(params.taskId))
        .catch(() => null);
    },
  },
);

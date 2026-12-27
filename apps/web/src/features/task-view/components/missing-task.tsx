import { Navigate } from "@tanstack/react-router";

import { WithArchivedTask } from "~/components/app-shell/archived-page-state";
import { NotFound } from "~/components/app-shell/not-found";
import { archivedTaskLink } from "~/lib/archived-link";

export function MissingTask({ taskId }: { taskId: string }) {
  return (
    <WithArchivedTask taskId={taskId} restored={<NotFound />}>
      {() => <Navigate {...archivedTaskLink(taskId)} replace />}
    </WithArchivedTask>
  );
}

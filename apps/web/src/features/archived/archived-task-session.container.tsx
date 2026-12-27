import { useParams } from "@tanstack/react-router";

import { ArchivedHeader } from "~/components/app-shell/archived-header";
import {
  taskItemOf,
  WithArchivedTask,
} from "~/components/app-shell/archived-page-state";
import { NotFound } from "~/components/app-shell/not-found";
import { Conversation } from "~/features/archived/components/conversation";
import { useStepOfSession } from "~/features/archived/hooks/use-step-of-session";

export function ArchivedTaskSessionContainer() {
  const { archivedTaskId, archivedSessionId } = useParams({
    from: "/_app/archived/tasks/$archivedTaskId/sessions/$archivedSessionId",
  });
  const stepId = useStepOfSession(archivedTaskId, archivedSessionId);
  return (
    <WithArchivedTask taskId={archivedTaskId}>
      {(task) => {
        const session = task.sessions.find(
          ({ id }) => id === archivedSessionId,
        );
        if (session === undefined) return <NotFound />;
        return (
          <main
            aria-label="Archived session"
            className="flex min-h-0 flex-1 flex-col"
          >
            <ArchivedHeader
              item={taskItemOf(task)}
              within={task}
              title={stepId ?? session.title}
              mono={stepId !== null}
            />
            <Conversation
              key={session.id}
              taskId={task.id}
              sessionId={session.id}
            />
          </main>
        );
      }}
    </WithArchivedTask>
  );
}

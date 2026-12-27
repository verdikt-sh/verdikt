import { Navigate, useParams } from "@tanstack/react-router";

import { ArchivedHeader } from "~/components/app-shell/archived-header";
import { WithArchivedTask } from "~/components/app-shell/archived-page-state";
import { NotFound } from "~/components/app-shell/not-found";
import { Conversation } from "~/features/archived/components/conversation";

export function ArchivedFlowConversationContainer() {
  const { archivedTaskId } = useParams({
    from: "/_app/archived/flow-conversations/$archivedTaskId",
  });
  return (
    <WithArchivedTask
      taskId={archivedTaskId}
      restored={<Navigate to="/flows" replace />}
    >
      {({ id, flowConversation }) => {
        if (flowConversation === null) return <NotFound />;
        const { sessionId, flowId, flowName } = flowConversation;
        return (
          <main
            aria-label="Archived flow conversation"
            className="flex min-h-0 flex-1 flex-col"
          >
            <ArchivedHeader
              item={{ kind: "conversation", conversation: { id, flowId } }}
              title={`/${flowName}`}
              mono
            />
            <Conversation key={sessionId} taskId={id} sessionId={sessionId} />
          </main>
        );
      }}
    </WithArchivedTask>
  );
}

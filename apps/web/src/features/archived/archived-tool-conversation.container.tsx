import { Navigate, useParams } from "@tanstack/react-router";

import { ArchivedHeader } from "~/components/app-shell/archived-header";
import { WithArchivedTask } from "~/components/app-shell/archived-page-state";
import { NotFound } from "~/components/app-shell/not-found";
import { Conversation } from "~/features/archived/components/conversation";

export function ArchivedToolConversationContainer() {
  const { archivedTaskId } = useParams({
    from: "/_app/archived/tool-conversations/$archivedTaskId",
  });
  return (
    <WithArchivedTask
      taskId={archivedTaskId}
      restored={<Navigate to="/flows/tools" replace />}
    >
      {({ id, toolConversation }) => {
        if (toolConversation === null) return <NotFound />;
        const { sessionId, repoId, toolName } = toolConversation;
        return (
          <main
            aria-label="Archived tool conversation"
            className="flex min-h-0 flex-1 flex-col"
          >
            <ArchivedHeader
              item={{
                kind: "conversation",
                conversation: { id, repoId, toolName },
              }}
              title={toolName}
              mono
            />
            <Conversation key={sessionId} taskId={id} sessionId={sessionId} />
          </main>
        );
      }}
    </WithArchivedTask>
  );
}

import type { ArchivedSession } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { useState } from "react";

import { ArchivedHeader } from "~/components/app-shell/archived-header";
import { ArchivedNote } from "~/components/app-shell/archived-page-state";
import { NotFound } from "~/components/app-shell/not-found";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Conversation } from "~/features/archived/components/conversation";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { archivedQuery } from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";

function SessionPage({ listed }: { listed: ArchivedSession | null }) {
  const [opened] = useState(listed);
  const session = listed ?? opened;
  if (session === null) return <NotFound />;
  return (
    <main
      aria-label="Archived session"
      className="flex min-h-0 flex-1 flex-col"
    >
      <ArchivedHeader
        item={{
          kind: "session",
          task: { id: session.taskId, title: session.taskTitle },
          session,
        }}
        title={session.title}
      />
      <Conversation
        key={session.id}
        taskId={session.taskId}
        sessionId={session.id}
      />
    </main>
  );
}

export function ArchivedSessionContainer() {
  const { archivedSessionId } = useParams({
    from: "/_app/archived/sessions/$archivedSessionId",
  });
  const space = useShownSpace();
  const archived = useQuery({
    ...archivedQuery(space.current),
    enabled: !space.isPending,
  });
  if (archived.data === undefined) {
    return archived.isError ? (
      <ArchivedNote text={MESSAGES["ARCHIVED.NOT_LOADED"].text} />
    ) : (
      <LoadingIndicator />
    );
  }
  return (
    <SessionPage
      key={archivedSessionId}
      listed={
        archived.data.sessions.find(({ id }) => id === archivedSessionId) ??
        null
      }
    />
  );
}

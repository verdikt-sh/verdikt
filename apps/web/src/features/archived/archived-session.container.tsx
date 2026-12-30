import type { ArchivedSession } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { useState } from "react";

import { useOtherSpaceHolding } from "~/api/other-space.queries";
import { ArchivedHeader } from "~/components/app-shell/archived-header";
import { ArchivedNote } from "~/components/app-shell/archived-page-state";
import { NotFound } from "~/components/app-shell/not-found";
import { OtherSpacePage } from "~/components/app-shell/other-space-page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Conversation } from "~/features/archived/components/conversation";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { archivedQuery } from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";

function SessionPage({
  listed,
  looking,
}: {
  listed: ArchivedSession | null;
  looking: boolean;
}) {
  const [opened] = useState(listed);
  const session = listed ?? opened;
  if (session === null) return looking ? <LoadingIndicator /> : <NotFound />;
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
  const listed =
    archived.data?.sessions.find(({ id }) => id === archivedSessionId) ?? null;
  const elsewhere = useOtherSpaceHolding({
    wanted: archived.data !== undefined && listed === null,
    query: archivedQuery,
    holds: ({ sessions }) =>
      sessions.some(({ id }) => id === archivedSessionId),
  });
  if (archived.data === undefined) {
    return archived.isError ? (
      <ArchivedNote text={MESSAGES["ARCHIVED.NOT_LOADED"].text} />
    ) : (
      <LoadingIndicator />
    );
  }
  if (elsewhere.space !== undefined) {
    return <OtherSpacePage what="archived session" space={elsewhere.space} />;
  }
  return (
    <SessionPage
      key={archivedSessionId}
      listed={listed}
      looking={elsewhere.isPending}
    />
  );
}

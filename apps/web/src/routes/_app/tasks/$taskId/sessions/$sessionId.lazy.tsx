import { createLazyFileRoute } from "@tanstack/react-router";

import { SessionWorkContainer } from "~/features/task-work/session-work.container";
import { KeptScreenContainer } from "~/features/terminal/kept-screen.container";
import { SessionTerminalContainer } from "~/features/terminal/session-terminal.container";

export const Route = createLazyFileRoute(
  "/_app/tasks/$taskId/sessions/$sessionId",
)({
  component: Session,
});

function Session() {
  const place = Route.useParams();
  return (
    <SessionWorkContainer
      terminal={<SessionTerminalContainer {...place} />}
      kept={<KeptScreenContainer sessionId={place.sessionId} />}
    />
  );
}

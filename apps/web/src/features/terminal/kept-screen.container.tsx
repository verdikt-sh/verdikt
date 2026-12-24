import { useParams } from "@tanstack/react-router";

import { useLastSessionScreen } from "~/api/session-screen.queries";
import { KeptScreen } from "~/features/terminal/components/kept-screen";
import { hasKeptXterm } from "~/features/terminal/lib/xterm-keep";

export function KeptScreenContainer() {
  const { sessionId } = useParams({
    from: "/_app/tasks/$taskId/sessions/$sessionId",
  });
  const lastScreen = useLastSessionScreen(sessionId, {
    enabled: !hasKeptXterm(sessionId),
  });
  return <KeptScreen place={sessionId} lastScreen={lastScreen} />;
}

import { useLastSessionScreen } from "~/api/session-screen.queries";
import { KeptScreen } from "~/features/terminal/components/kept-screen";
import { hasKeptXterm } from "~/features/terminal/lib/xterm-keep";

export function KeptScreenContainer({ sessionId }: { sessionId: string }) {
  const lastScreen = useLastSessionScreen(sessionId, {
    enabled: !hasKeptXterm(sessionId),
  });
  return <KeptScreen place={sessionId} lastScreen={lastScreen} />;
}

import { ServerBanner } from "~/features/server/components/server-banner";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { useServerCheck } from "~/hooks/use-server-check";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";

export function ServerBannerContainer() {
  const status = useHostConnectionStatus();
  const { connection } = useCurrentConnection();
  const shown = useShownUnreachable(connection?.link ?? null);
  const { check, checking } = useServerCheck(connection, shown);

  if (status !== "connected" || connection === null || !shown) {
    return null;
  }
  return (
    <ServerBanner
      server={connection.server.host}
      retrying={checking}
      onRetry={check}
    />
  );
}

import { useSyncStatus } from "~/api/sync.queries";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";

export function useShownOffline(): { offline: boolean; justLost: boolean } {
  const { connection } = useCurrentConnection();
  const saysOffline =
    useSyncStatus(({ state }) => state === "offline").data === true;
  const unreachable =
    connection !== null && (saysOffline || connection.link === "unreachable");
  const offline = useShownUnreachable(
    connection === null ? null : unreachable ? "unreachable" : connection.link,
  );
  return { offline, justLost: unreachable && !offline };
}

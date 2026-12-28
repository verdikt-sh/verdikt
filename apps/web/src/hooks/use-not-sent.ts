import { useSyncUnsent } from "~/api/unsent.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useShownOffline } from "~/hooks/use-shown-offline";
import { NOTHING_NOT_SENT, type NotSent } from "~/lib/unsent-item";

export function useNotSent(): NotSent | null {
  const unsent = useSyncUnsent();
  const { current } = useShownSpace();
  const { offline, justLost } = useShownOffline();
  if (current === null) {
    return NOTHING_NOT_SENT;
  }
  if (unsent === null) {
    return null;
  }
  const { count, waiting, trouble } = unsent;
  return {
    count,
    waiting: justLost && !trouble ? 0 : waiting,
    trouble,
    offline,
  };
}

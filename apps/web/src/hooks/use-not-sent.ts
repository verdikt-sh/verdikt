import { useSyncUnsent } from "~/api/unsent.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useShownOffline } from "~/hooks/use-shown-offline";
import type { NotSent } from "~/lib/unsent-item";

const NOTHING: NotSent = {
  count: 0,
  waiting: 0,
  trouble: false,
  offline: false,
};

export function useNotSent(): NotSent {
  const { count, waiting, trouble } = useSyncUnsent();
  const { current } = useShownSpace();
  const { offline, justLost } = useShownOffline();
  return current === null
    ? NOTHING
    : {
        count,
        waiting: justLost && !trouble ? 0 : waiting,
        trouble,
        offline,
      };
}

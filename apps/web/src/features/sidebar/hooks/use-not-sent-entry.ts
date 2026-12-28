import { useMatchRoute } from "@tanstack/react-router";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { useNotSent } from "~/hooks/use-not-sent";
import { notSentTotal } from "~/lib/unsent-item";

export function useNotSentEntry(): number | null {
  const total = notSentTotal(useNotSent());
  const { current } = useShownSpace();
  const open = useMatchRoute()({ to: "/not-sent" }) !== false;
  return current !== null && (total > 0 || open) ? total : null;
}

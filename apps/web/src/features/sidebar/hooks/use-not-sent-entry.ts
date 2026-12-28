import { useMatchRoute } from "@tanstack/react-router";

import { useUnsentEverywhere } from "~/api/unsent.queries";

export function useNotSentEntry(): number | null {
  const { count } = useUnsentEverywhere();
  const open = useMatchRoute()({ to: "/not-sent" }) !== false;
  return count > 0 || open ? count : null;
}

import { useSyncExternalStore } from "react";

import { watchWindowFocus, windowFocused } from "~/lib/window-focus";

export function useWindowFocused(): boolean {
  return useSyncExternalStore(watchWindowFocus, windowFocused);
}

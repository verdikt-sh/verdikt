import { useSyncExternalStore } from "react";

import { hostFullScreen, onFullScreenChange } from "~/lib/host";

export function useFullScreen(): boolean {
  return useSyncExternalStore(onFullScreenChange, hostFullScreen);
}

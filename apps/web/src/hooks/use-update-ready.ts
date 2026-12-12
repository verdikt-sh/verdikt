import { useSyncExternalStore } from "react";

import { onUpdateReady, updateReady } from "~/lib/host";

export function useUpdateReady(): string | null {
  return useSyncExternalStore(onUpdateReady, updateReady);
}

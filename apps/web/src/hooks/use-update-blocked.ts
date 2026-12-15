import type { UpdateBlock } from "@repo/sdk/electron-bridge";
import { useSyncExternalStore } from "react";

import { onUpdateBlocked, updateBlocked } from "~/lib/host";

export function useUpdateBlocked(): UpdateBlock | null {
  return useSyncExternalStore(onUpdateBlocked, updateBlocked);
}

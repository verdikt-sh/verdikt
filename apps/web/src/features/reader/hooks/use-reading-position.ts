import { useLayoutEffect, useState } from "react";

import type {
  ListPosition,
  MeasuredVirtualListHandle,
} from "~/components/virtual-list";
import {
  leaveAt,
  positionToOpenAt,
  type ReadPlace,
} from "~/features/reader/stores/reading-positions";

export function useReadingPosition(
  list: React.RefObject<MeasuredVirtualListHandle | null>,
  { key, view, fingerprint }: ReadPlace,
): ListPosition | null {
  const [openAt] = useState(() => positionToOpenAt({ key, view, fingerprint }));
  useLayoutEffect(() => {
    const handle = list.current;
    return () => {
      if (handle !== null)
        leaveAt({ key, view, fingerprint }, handle.position());
    };
  }, [list, key, view, fingerprint]);
  return openAt;
}

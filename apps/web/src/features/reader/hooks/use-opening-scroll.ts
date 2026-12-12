import { useLayoutEffect, useRef } from "react";

import type {
  ListPosition,
  MeasuredVirtualListHandle,
} from "~/components/virtual-list";
import { blockKey } from "~/features/reader/lib/reading/block-key";

type OpeningScroll = {
  list: React.RefObject<MeasuredVirtualListHandle | null>;
  openAt: ListPosition | null;
  opening: number | null;
  firstCovered: number | null;
};

export function useOpeningScroll({
  list,
  openAt,
  opening,
  firstCovered,
}: OpeningScroll): void {
  const opened = useRef(false);
  const coveredFrom = useRef(openAt === null ? null : firstCovered);

  useLayoutEffect(() => {
    if (opening === null || opened.current) return;
    opened.current = true;
    list.current?.scrollToKey(blockKey(opening), { align: "start" });
  }, [list, opening]);

  useLayoutEffect(() => {
    if (coveredFrom.current === firstCovered) return;
    coveredFrom.current = firstCovered;
    if (firstCovered === null) return;
    list.current?.scrollToKey(blockKey(Math.max(0, firstCovered - 1)), {
      align: "start",
    });
  }, [list, firstCovered]);
}

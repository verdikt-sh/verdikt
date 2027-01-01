import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { VirtualColumns } from "~/components/virtual-columns";
import { BoardColumn } from "~/features/board/components/board-column";
import { useWarmOnPoint } from "~/features/board/hooks/use-warm-on-point";
import {
  keepBoardScroll,
  readBoardScroll,
  useBoardMembers,
} from "~/features/board/stores/board";
import { useShownOffline } from "~/hooks/use-shown-offline";

const COLUMN_WIDTH = 256;

const COLUMN_GAP = 12;

function restoreScroll(scroller: HTMLElement): () => void {
  const { left, top } = readBoardScroll();
  scroller.scrollTo({ left, top });
  const frame = requestAnimationFrame(() => {
    if (scroller.scrollTop !== top || scroller.scrollLeft !== left) {
      scroller.scrollTo({ left, top });
    }
  });
  return () => {
    cancelAnimationFrame(frame);
  };
}

export function BoardColumns() {
  const members = useBoardMembers();
  const { offline } = useShownOffline();
  const warming = useWarmOnPoint({ offline });
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const restored = useRef(false);
  const reached = useRef(readBoardScroll());

  useEffect(
    () => () => {
      keepBoardScroll(reached.current);
    },
    [],
  );

  useLayoutEffect(() => {
    if (scroller === null || restored.current || members.length === 0) return;
    restored.current = true;
    return restoreScroll(scroller);
  }, [scroller, members]);

  return (
    <div
      ref={setScroller}
      role="region"
      aria-label="Board columns"
      className="min-h-0 flex-1 overflow-auto p-4"
      onScroll={(event) => {
        reached.current = {
          left: event.currentTarget.scrollLeft,
          top: event.currentTarget.scrollTop,
        };
      }}
    >
      {scroller !== null && (
        <VirtualColumns
          columns={members}
          columnKey={(member) => member.id}
          width={COLUMN_WIDTH}
          gap={COLUMN_GAP}
          scrollParent={scroller}
          aria-label="Members"
          renderColumn={(member) => (
            <BoardColumn
              member={member}
              scrollParent={scroller}
              warming={warming}
              offline={offline}
            />
          )}
        />
      )}
    </div>
  );
}

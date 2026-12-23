import { useLayoutEffect, useState } from "react";

import {
  AT_CORNER,
  type Box,
  clearPlace,
  type Corner,
  type Place,
  type Size,
} from "~/lib/clear-place";

const LOOK_AGAIN_MS = 250;

const NOT_DRAWN_YET_MS = 16;

const HEADER_BOTTOM = 52;

const ACTIONS =
  'a[href], button, input, textarea, select, [contenteditable="true"], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="treeitem"], [role="combobox"]';

type Notice = { element: Element; size: Size; held: boolean };

type Asked = {
  shown: boolean;
  corner: Corner;
  edge: number;
  read: () => Notice | null;
};

function areaOf(edge: number): Box {
  return {
    left: edge,
    top: HEADER_BOTTOM,
    right: window.innerWidth - edge,
    bottom: window.innerHeight - edge,
  };
}

function inside({ left, top, right, bottom }: Box, area: Box): boolean {
  return (
    right > left &&
    bottom > top &&
    left < area.right &&
    right > area.left &&
    top < area.bottom &&
    bottom > area.top
  );
}

function actionsIn(area: Box, notice: Element): Box[] {
  return [...document.querySelectorAll(ACTIONS)].flatMap((element) => {
    if (notice.contains(element)) {
      return [];
    }
    const box = element.getBoundingClientRect();
    return inside(box, area) &&
      element.checkVisibility({ visibilityProperty: true })
      ? [box]
      : [];
  });
}

export function useClearPlace({ shown, corner, edge, read }: Asked): Place {
  const [place, setPlace] = useState(AT_CORNER);

  useLayoutEffect(() => {
    if (!shown) {
      return undefined;
    }
    let from: Place | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const look = (): void => {
      const notice = read();
      timer = setTimeout(
        look,
        notice === null ? NOT_DRAWN_YET_MS : LOOK_AGAIN_MS,
      );
      if (notice === null || notice.held) {
        return;
      }
      const area = areaOf(edge);
      const next = clearPlace({
        size: notice.size,
        corner,
        area,
        actions: actionsIn(area, notice.element),
        from: from ?? AT_CORNER,
      });
      if (next.x !== from?.x || next.y !== from.y) {
        from = next;
        setPlace((shownAt) =>
          shownAt.x === next.x && shownAt.y === next.y ? shownAt : next,
        );
      }
    };
    look();
    return () => {
      clearTimeout(timer);
    };
  }, [shown, corner, edge, read]);

  return shown ? place : AT_CORNER;
}

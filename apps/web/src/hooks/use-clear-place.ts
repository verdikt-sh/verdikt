import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import {
  type Action,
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

const CONTROLS =
  'button, input, textarea, select, [contenteditable="true"], [role="button"]';

const CONTROL_COST = 100;

const ACTIONS =
  'a[href], button, input, textarea, select, [contenteditable="true"], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="treeitem"], [role="combobox"]';

type Notice = { element: Element; sizes: readonly Size[]; held: boolean };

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

function actionsIn(area: Box, notice: Element): Action[] {
  return [...document.querySelectorAll(ACTIONS)].flatMap((element) => {
    if (notice.contains(element)) {
      return [];
    }
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const box = { left, top, right, bottom };
    return inside(box, area) &&
      element.checkVisibility({ visibilityProperty: true })
      ? [{ ...box, cost: element.matches(CONTROLS) ? CONTROL_COST : 1 }]
      : [];
  });
}

export function useClearPlace({ shown, corner, edge, read }: Asked): Place {
  const [place, setPlace] = useState(AT_CORNER);
  const from = useRef(AT_CORNER);
  const readNow = useEffectEvent(read);

  useLayoutEffect(() => {
    if (!shown) {
      return undefined;
    }
    from.current = AT_CORNER;
    let seen = "";
    let timer: ReturnType<typeof setTimeout>;
    const look = (): void => {
      const notice = readNow();
      timer = setTimeout(
        look,
        notice === null ? NOT_DRAWN_YET_MS : LOOK_AGAIN_MS,
      );
      if (notice === null || notice.held) {
        return;
      }
      const area = areaOf(edge);
      const { sizes } = notice;
      const actions = actionsIn(area, notice.element);
      const sight = JSON.stringify([area, sizes, actions]);
      if (sight === seen) {
        return;
      }
      seen = sight;
      const next = clearPlace({
        sizes,
        corner,
        area,
        actions,
        from: from.current,
      });
      from.current = next;
      setPlace((shownAt) =>
        shownAt.x === next.x && shownAt.y === next.y ? shownAt : next,
      );
    };
    look();
    return () => {
      clearTimeout(timer);
    };
  }, [shown, corner, edge]);

  return shown ? place : AT_CORNER;
}

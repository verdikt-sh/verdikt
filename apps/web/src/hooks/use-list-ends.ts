import { useEffect, useLayoutEffect, useRef } from "react";

import { USER_SCROLL_INPUTS } from "~/lib/user-scroll-inputs";

type ScrolledContent = {
  list: React.RefObject<HTMLElement | null>;
  scrollParent: HTMLElement | null | undefined;
  measured: boolean;
  height: number;
  rows: readonly unknown[];
};

type LaidOut = { rows: readonly unknown[]; height: number; end: number };

function endOf(scroller: HTMLElement): number {
  return scroller.scrollHeight - scroller.clientHeight;
}

function isAt(scroller: HTMLElement, top: number): boolean {
  return top > 0 && Math.abs(scroller.scrollTop - top) <= 1;
}

function moveTo(scroller: HTMLElement, top: number): void {
  scroller.scrollTop = top;
}

function edgeAskedBy(event: Event): "start" | "end" | null {
  if (!(event instanceof KeyboardEvent)) return null;
  if (event.key === "End" || (event.metaKey && event.key === "ArrowDown")) {
    return "end";
  }
  return event.key === "Home" || (event.metaKey && event.key === "ArrowUp")
    ? "start"
    : null;
}

export function useListEnds({
  list,
  scrollParent,
  measured,
  height,
  rows,
}: ScrolledContent): void {
  const laidOut = useRef<LaidOut | null>(null);
  const atEnd = useRef(false);

  useLayoutEffect(() => {
    const scrolled = scrollParent === undefined ? list.current : scrollParent;
    if (!measured || scrolled === null) return;
    const before = laidOut.current;
    const end = endOf(scrolled);
    laidOut.current = { rows, height, end };
    if (before?.rows !== rows) {
      atEnd.current = false;
      return;
    }
    if (before.height === height) return;
    if (atEnd.current || isAt(scrolled, before.end)) {
      atEnd.current = true;
      moveTo(scrolled, end);
    }
  }, [list, scrollParent, measured, height, rows]);

  useEffect(() => {
    const scrolled = scrollParent === undefined ? list.current : scrollParent;
    if (!measured || scrolled === null) return undefined;
    let asked: "start" | "end" | null = null;
    const onInput = (event: Event): void => {
      asked = edgeAskedBy(event);
    };
    const onScroll = (): void => {
      const end = endOf(scrolled);
      if (asked !== null) moveTo(scrolled, asked === "end" ? end : 0);
      atEnd.current = isAt(scrolled, end);
    };
    for (const input of USER_SCROLL_INPUTS) {
      document.addEventListener(input, onInput, {
        capture: true,
        passive: true,
      });
    }
    scrolled.addEventListener("scroll", onScroll, { capture: true });
    return () => {
      for (const input of USER_SCROLL_INPUTS) {
        document.removeEventListener(input, onInput, { capture: true });
      }
      scrolled.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [list, scrollParent, measured]);
}

import { useSyncExternalStore } from "react";

export type ScrollEdges = { start: boolean; end: boolean };

const NONE: ScrollEdges = { start: false, end: false };
const START: ScrollEdges = { start: true, end: false };
const END: ScrollEdges = { start: false, end: true };
const BOTH: ScrollEdges = { start: true, end: true };

function noSubscription(): () => void {
  return () => undefined;
}

function edgesOf(element: HTMLElement | null): ScrollEdges {
  if (element === null) return NONE;
  const { scrollLeft, scrollWidth, clientWidth } = element;
  const start = scrollLeft > 1;
  const end = scrollLeft + clientWidth < scrollWidth - 1;
  if (start && end) return BOTH;
  if (start) return START;
  return end ? END : NONE;
}

export function useScrollEdges(element: HTMLElement | null): ScrollEdges {
  return useSyncExternalStore(
    (notify) => {
      if (element === null || typeof ResizeObserver === "undefined") {
        return noSubscription();
      }
      const resizes = new ResizeObserver(notify);
      resizes.observe(element);
      const children = new MutationObserver(notify);
      children.observe(element, { childList: true });
      element.addEventListener("scroll", notify, { passive: true });
      return () => {
        resizes.disconnect();
        children.disconnect();
        element.removeEventListener("scroll", notify);
      };
    },
    () => edgesOf(element),
  );
}

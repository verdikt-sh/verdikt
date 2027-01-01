import { useRef, useSyncExternalStore } from "react";

type Width = { element: HTMLElement | null; width: number };

function noSubscription(): () => void {
  return () => undefined;
}

function widthOf(cache: Width, element: HTMLElement | null): number {
  if (cache.element !== element) {
    cache.element = element;
    cache.width = element?.clientWidth ?? 0;
  }
  return cache.width;
}

export function useWidthAtLeast(
  element: HTMLElement | null,
  min: number,
): boolean {
  const cache = useRef<Width>({ element: null, width: 0 });
  return useSyncExternalStore(
    (notify) => {
      if (element === null || typeof ResizeObserver === "undefined") {
        return noSubscription();
      }
      const observer = new ResizeObserver(() => {
        cache.current = { element, width: element.clientWidth };
        notify();
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
      };
    },
    () => widthOf(cache.current, element) >= min,
  );
}

import { type RefObject, useEffect } from "react";

const MARGIN = "2000px";

export function useNearSlices(
  diff: RefObject<HTMLElement | null>,
  slices: number,
): void {
  useEffect(() => {
    const element = diff.current;
    if (element === null || slices === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          target.toggleAttribute("data-near", isIntersecting);
        }
      },
      { root: element.closest("[role='document']"), rootMargin: MARGIN },
    );
    for (const slice of element.querySelectorAll("[data-slice]")) {
      observer.observe(slice);
    }
    return () => {
      observer.disconnect();
    };
  }, [diff, slices]);
}

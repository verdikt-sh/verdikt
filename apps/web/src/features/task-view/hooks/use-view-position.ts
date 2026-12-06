import { useLayoutEffect } from "react";

import { keptViewPosition, rememberViewPosition } from "~/lib/task-panels";
import { USER_SCROLL_INPUTS } from "~/lib/user-scroll-inputs";

export function useViewPosition(
  taskId: string,
  scroller: HTMLElement | null,
): void {
  useLayoutEffect(() => {
    if (scroller === null) return;
    let wanted = keptViewPosition(taskId) ?? 0;
    let handedOver = false;
    let gesture = false;
    const contentTooShort = (): boolean =>
      scroller.scrollTop < wanted &&
      scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
    const restore = (): void => {
      if (gesture || Math.abs(scroller.scrollTop - wanted) < 1) return;
      scroller.scrollTo({ top: wanted, behavior: "instant" });
    };
    const track = (): void => {
      if (gesture) {
        wanted = scroller.scrollTop;
      } else if (!handedOver) {
        restore();
      } else if (!contentTooShort()) {
        wanted = scroller.scrollTop;
      }
    };
    const userScrolls = (): void => {
      handedOver = true;
      gesture = true;
    };
    const remember = (): void => {
      gesture = false;
      rememberViewPosition(taskId, wanted);
    };
    restore();
    const growing = new ResizeObserver(restore);
    for (const child of scroller.children) growing.observe(child);
    scroller.addEventListener("scroll", track, { passive: true });
    scroller.addEventListener("scrollend", remember);
    for (const type of USER_SCROLL_INPUTS) {
      scroller.addEventListener(type, userScrolls, { passive: true });
    }
    return () => {
      growing.disconnect();
      scroller.removeEventListener("scroll", track);
      scroller.removeEventListener("scrollend", remember);
      for (const type of USER_SCROLL_INPUTS) {
        scroller.removeEventListener(type, userScrolls);
      }
      remember();
    };
  }, [taskId, scroller]);
}

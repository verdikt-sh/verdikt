import { useEffect, useRef } from "react";

import { useFilesOpener } from "~/features/reader/hooks/use-files-opener";
import { useHeldTyping } from "~/features/reader/hooks/use-held-typing";
import { searchFieldIn } from "~/features/reader/lib/files-search-field";

const FRAMES_TO_UNFOLD = 30;

export function FilesList({ children }: { children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const waiting = useRef(0);
  const typing = useHeldTyping();
  useEffect(
    () => () => {
      cancelAnimationFrame(waiting.current);
    },
    [],
  );
  const focusOnceShown = (frames: number): void => {
    cancelAnimationFrame(waiting.current);
    const field = searchFieldIn(root.current);
    const folded = field !== null && field.closest("[inert]") !== null;
    if (folded && frames > 0) {
      waiting.current = requestAnimationFrame(() => {
        focusOnceShown(frames - 1);
      });
      return;
    }
    field?.focus();
    typing.release();
  };
  useFilesOpener(() => {
    typing.hold();
    focusOnceShown(FRAMES_TO_UNFOLD);
  });
  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col">
      {children}
    </div>
  );
}

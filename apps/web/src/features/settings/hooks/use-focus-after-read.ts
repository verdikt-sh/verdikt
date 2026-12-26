import { type RefObject, useEffect, useEffectEvent, useRef } from "react";

export function useFocusAfterRead(
  readAt: number,
  places: readonly RefObject<HTMLElement | null>[],
): () => void {
  const askedAt = useRef<number | null>(null);
  const land = useEffectEvent((at: number) => {
    if (askedAt.current === null || askedAt.current === at) {
      return;
    }
    askedAt.current = null;
    const lost =
      document.activeElement === null ||
      document.activeElement === document.body;
    if (lost) {
      places.find((place) => place.current !== null)?.current?.focus();
    }
  });
  useEffect(() => {
    land(readAt);
  }, [readAt]);
  return () => {
    askedAt.current = readAt;
  };
}

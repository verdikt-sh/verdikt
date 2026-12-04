import { useEffect, useEffectEvent, useRef } from "react";

export function useCountdown({
  running,
  durationMs,
  onEnd,
}: {
  running: boolean;
  durationMs: number;
  onEnd: () => void;
}): void {
  const left = useRef(durationMs);
  const end = useEffectEvent(onEnd);
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const timer = setTimeout(() => {
      end();
    }, left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(0, left.current - (Date.now() - started));
    };
  }, [running]);
}

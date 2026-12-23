import { useEffect, useEffectEvent, useRef } from "react";

type Awaited = { on: string | null; loading: boolean };

export function useHeldPress(
  { on, loading }: Awaited,
  act: () => void,
): () => void {
  const held = useRef<string | null>(null);
  const actOnHeld = useEffectEvent(act);
  useEffect(() => {
    if (held.current === null || (loading && held.current === on)) {
      return;
    }
    const due = held.current === on;
    held.current = null;
    if (due) {
      actOnHeld();
    }
  }, [on, loading]);
  return () => {
    if (loading) {
      held.current = on;
    } else {
      act();
    }
  };
}

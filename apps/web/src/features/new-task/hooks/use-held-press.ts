import { useEffect, useEffectEvent, useRef } from "react";

type Awaited = { on: string | null; loading: boolean };

type Held<Given> = { on: string | null; given: Given };

export function useHeldPress<Given = void>(
  { on, loading }: Awaited,
  act: (given: Given) => void,
): { press: (given: Given) => void; forget: () => void } {
  const held = useRef<Held<Given> | null>(null);
  const actOnHeld = useEffectEvent(act);
  useEffect(() => {
    const { current } = held;
    if (current === null || (loading && current.on === on)) {
      return;
    }
    held.current = null;
    if (current.on === on) {
      actOnHeld(current.given);
    }
  }, [on, loading]);
  return {
    press: (given) => {
      if (loading) {
        held.current = { on, given };
      } else {
        act(given);
      }
    },
    forget: () => {
      held.current = null;
    },
  };
}

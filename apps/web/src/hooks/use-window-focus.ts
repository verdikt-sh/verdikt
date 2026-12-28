import { useEffect, useEffectEvent } from "react";

export function useWindowFocus(onFocus: () => void): void {
  const focused = useEffectEvent(onFocus);

  useEffect(() => {
    const listener = (): void => {
      focused();
    };
    window.addEventListener("focus", listener);
    return () => {
      window.removeEventListener("focus", listener);
    };
  }, []);
}

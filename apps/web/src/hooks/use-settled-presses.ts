import { useLayoutEffect } from "react";

const QUIET_MS = 400;

const MODIFIERS = new Set(["Alt", "Control", "Meta", "Shift"]);

const ANSWERS = new Set(["Enter", "Escape", " "]);

function swallow(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

export function useSettledPresses(): void {
  useLayoutEffect(() => {
    let last = performance.now();
    const early = (): boolean => {
      const now = performance.now();
      if (now - last >= QUIET_MS) return false;
      last = now;
      return true;
    };
    const onKey = (event: KeyboardEvent): void => {
      if (MODIFIERS.has(event.key)) return;
      if ((event.repeat && ANSWERS.has(event.key)) || early()) swallow(event);
    };
    let ignored = false;
    const onPress = (event: PointerEvent): void => {
      ignored = early();
      if (ignored) swallow(event);
    };
    const onClick = (event: MouseEvent): void => {
      if (ignored || early()) swallow(event);
      ignored = false;
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("click", onClick, true);
    };
  }, []);
}

import { type RefObject, useEffect, useEffectEvent } from "react";

const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

const CONTROL = "a, button, [role=menu]";

type PickKeys = {
  filter: RefObject<HTMLInputElement | null>;
  onMove: (by: number) => void;
  onEnter: () => void;
};

function isFree(event: KeyboardEvent): boolean {
  return !(
    event.defaultPrevented ||
    event.isComposing ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey
  );
}

function onAControl(event: KeyboardEvent): boolean {
  return (
    event.target instanceof Element && event.target.closest(CONTROL) !== null
  );
}

export function usePickKeys({ filter, onMove, onEnter }: PickKeys): void {
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (!isFree(event) || document.querySelector("[role=dialog]") !== null) {
      return;
    }
    if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
      return;
    }
    const by = STEPS[event.key];
    if (by !== undefined) {
      event.preventDefault();
      filter.current?.focus();
      onMove(by);
    } else if (event.key === "Enter" && !onAControl(event)) {
      event.preventDefault();
      onEnter();
    }
  });
  useEffect(() => {
    filter.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      press(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [filter]);
}

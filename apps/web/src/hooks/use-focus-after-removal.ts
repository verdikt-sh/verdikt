import { type RefObject, useLayoutEffect, useRef } from "react";

import { focusedElement } from "~/lib/focused-element";

type FocusAfterRemoval = {
  area: RefObject<HTMLDivElement | null>;
  removing: (index: number) => void;
  renaming: (key: string) => void;
};

type Leaving =
  | { kind: "removed"; index: number; keys: string }
  | { kind: "renamed"; key: string; keys: string };

function chipToFocus(area: HTMLElement, leaving: Leaving): Element | null {
  const chips = [...area.querySelectorAll("[data-removable-chip]")];
  if (leaving.kind === "removed") {
    return chips[Math.min(leaving.index, chips.length - 1)] ?? area;
  }
  return focusedElement() === null
    ? (chips.find(
        (chip) => chip.getAttribute("data-removable-chip") === leaving.key,
      ) ?? null)
    : null;
}

export function useFocusAfterRemoval(
  labels: readonly { key: string }[],
): FocusAfterRemoval {
  const area = useRef<HTMLDivElement>(null);
  const left = useRef<Leaving | null>(null);
  const keys = labels.map(({ key }) => key).join("\n");
  useLayoutEffect(() => {
    const leaving = left.current;
    if (leaving === null || leaving.keys === keys || area.current === null) {
      return;
    }
    left.current = null;
    const next = chipToFocus(area.current, leaving);
    [...(next?.querySelectorAll("button") ?? [])].at(-1)?.focus();
  }, [keys]);
  return {
    area,
    removing: (index) => {
      left.current = { kind: "removed", index, keys };
    },
    renaming: (key) => {
      left.current = { kind: "renamed", key, keys };
    },
  };
}

import { useLayoutEffect, useState } from "react";

type Next = (near: HTMLElement) => HTMLElement | null;

type Held = { near: HTMLElement | null; inside: HTMLElement | null };

type FocusSpot = {
  near: (element: HTMLElement | null) => void;
  inside: (element: HTMLElement | null) => void;
  left: () => void;
};

function focusSpot(next: Next): FocusSpot {
  const held: Held = { near: null, inside: null };
  return {
    near: (element) => {
      held.near = element ?? held.near;
    },
    inside: (element) => {
      held.inside = element ?? held.inside;
    },
    left: () => {
      const { near, inside } = held;
      const focused = document.activeElement;
      if (
        near === null ||
        (!near.contains(focused) && inside?.contains(focused) !== true)
      ) {
        return;
      }
      const target = next(near);
      setTimeout(() => {
        if (document.activeElement === document.body) {
          target?.focus();
        }
      });
    },
  };
}

export function useFocusMovesOn(next: Next): Omit<FocusSpot, "left"> {
  const [spot] = useState(() => focusSpot(next));
  useLayoutEffect(
    () => () => {
      spot.left();
    },
    [spot],
  );
  return spot;
}

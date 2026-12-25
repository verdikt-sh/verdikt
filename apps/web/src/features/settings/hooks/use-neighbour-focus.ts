import { useRef } from "react";

import { neighboursOf } from "~/features/settings/lib/neighbours";

type NeighbourFocus<Item> = {
  keep: (item: Item) => (button: HTMLButtonElement | null) => void;
  buttonOf: (item: Item) => HTMLButtonElement | null;
  moveOn: (item: Item, fallback: HTMLElement | null) => void;
};

export function useNeighbourFocus<Item extends { id: string }>(
  items: Item[],
): NeighbourFocus<Item> {
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const buttonOf = ({ id }: Item): HTMLButtonElement | null =>
    buttons.current.get(id) ?? null;
  return {
    buttonOf,
    keep:
      ({ id }) =>
      (button) => {
        if (button === null) {
          buttons.current.delete(id);
        } else {
          buttons.current.set(id, button);
        }
      },
    moveOn: (item, fallback) => {
      const next = neighboursOf(items, item)
        .map((neighbour) => buttonOf(neighbour))
        .find((button) => button !== null);
      (next ?? fallback)?.focus();
    },
  };
}

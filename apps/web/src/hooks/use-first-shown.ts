import { useState } from "react";

export type FirstShown<Item> = {
  shown: readonly Item[];
  toggle: { isWhole: boolean; total: number; onToggle: () => void } | null;
};

export function useFirstShown<Item>(
  items: readonly Item[],
  atMost: number,
): FirstShown<Item> {
  const [isWhole, setIsWhole] = useState(false);
  return {
    shown: isWhole ? items : items.slice(0, atMost),
    toggle:
      items.length <= atMost
        ? null
        : {
            isWhole,
            total: items.length,
            onToggle: () => {
              setIsWhole(!isWhole);
            },
          },
  };
}

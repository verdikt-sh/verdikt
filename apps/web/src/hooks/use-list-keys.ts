import { type KeyboardEvent, type MouseEvent, useId, useState } from "react";

type ListKeysOptions = {
  keys: readonly string[];
  startsAtFirst: boolean;
  pickKeys: readonly string[];
  onPick: (index: number) => void;
  onClose: () => void;
};

export type ListOptionProps = {
  id: string;
  selected: boolean;
  onMouseMove: (event: MouseEvent) => void;
  onClick: () => void;
};

type ListKeys = {
  listId: string;
  activeId: string | undefined;
  optionProps: (index: number) => ListOptionProps;
  reset: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
};

function isPlain(event: KeyboardEvent): boolean {
  return !(
    event.nativeEvent.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  );
}

export function useListKeys({
  keys,
  startsAtFirst,
  pickKeys,
  onPick,
  onClose,
}: ListKeysOptions): ListKeys {
  const listId = useId();
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const count = keys.length;
  const at = highlighted === null ? -1 : keys.indexOf(highlighted);
  const first = startsAtFirst && count > 0 ? 0 : null;
  const active = at === -1 ? first : at;
  const optionId = (index: number): string => `${listId}-option-${index}`;
  const highlight = (index: number): void => {
    setHighlighted(keys[index] ?? null);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      highlight(active === null ? 0 : (active + 1) % count);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      highlight(((active ?? 0) + count - 1) % count);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (
      active !== null &&
      pickKeys.includes(event.key) &&
      isPlain(event)
    ) {
      event.preventDefault();
      onPick(active);
    }
  };

  return {
    listId,
    activeId: active === null ? undefined : optionId(active),
    optionProps: (index) => ({
      id: optionId(index),
      selected: index === active,
      onMouseMove: (event) => {
        if (event.movementX !== 0 || event.movementY !== 0) {
          highlight(index);
        }
      },
      onClick: () => {
        onPick(index);
      },
    }),
    reset: () => {
      setHighlighted(null);
    },
    onKeyDown,
  };
}

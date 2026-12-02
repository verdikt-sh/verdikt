import { useEffect, useEffectEvent } from "react";

import { hostPlatform } from "~/lib/host";
import { pressesShortcut } from "~/lib/shortcut-keys";

type CloseOptions = { layer?: boolean };

type Listening = { on: EventTarget | null; area: Node | null };

function within(event: Event, area: Node | null): boolean {
  return (
    area === null ||
    (event.target instanceof Node && area.contains(event.target))
  );
}

function useCloseOn(
  onClose: (event: KeyboardEvent) => void,
  { on, area }: Listening,
): void {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (hostPlatform === null || on === null) {
      return;
    }
    const platform = hostPlatform;
    const onKeyDown = (event: Event): void => {
      if (
        !(event instanceof KeyboardEvent) ||
        event.defaultPrevented ||
        event.isComposing ||
        !pressesShortcut(event, { id: "close", platform }) ||
        !within(event, area)
      ) {
        return;
      }
      close(event);
    };
    on.addEventListener("keydown", onKeyDown);
    return () => {
      on.removeEventListener("keydown", onKeyDown);
    };
  }, [on, area]);
}

export function useClose(
  onClose: (event: KeyboardEvent) => void,
  options: CloseOptions = {},
): void {
  useCloseOn(onClose, {
    on: options.layer === true ? document : window,
    area: null,
  });
}

export function useCloseWithin(
  area: HTMLElement | null,
  onClose: (event: KeyboardEvent) => void,
): void {
  useCloseOn(onClose, { on: area?.ownerDocument.body ?? null, area });
}

import { useEffect, useEffectEvent } from "react";

import { hostPlatform } from "~/lib/host";
import { pressesShortcut } from "~/lib/shortcut-keys";

function isConfirm(event: KeyboardEvent, platform: string): boolean {
  return (
    !event.defaultPrevented &&
    !event.isComposing &&
    pressesShortcut(event, { id: "confirm", platform })
  );
}

export function useConfirm(onConfirm: () => void, active: boolean): void {
  const confirm = useEffectEvent(onConfirm);
  useEffect(() => {
    if (!active || hostPlatform === null) {
      return;
    }
    const platform = hostPlatform;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isConfirm(event, platform)) {
        return;
      }
      event.preventDefault();
      confirm();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [active]);
}

export function useConfirmOverMenus(onConfirm: () => void): void {
  const confirm = useEffectEvent(onConfirm);
  useEffect(() => {
    if (hostPlatform === null) {
      return;
    }
    const platform = hostPlatform;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isConfirm(event, platform)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      confirm();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, []);
}

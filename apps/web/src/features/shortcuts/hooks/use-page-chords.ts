import { shortcutPressed, yieldsToTerminal } from "@repo/sdk/electron-bridge";
import { useEffect, useEffectEvent } from "react";

import { useKeymap } from "~/components/app-shell/keymap-provider";
import { trackActivity } from "~/lib/activity";
import { chooseShortcut } from "~/lib/host";
import { keyPressOf } from "~/lib/shortcut-keys";
import { terminalHasFocus } from "~/lib/terminal-focus";

export function usePageChords(): void {
  const keymap = useKeymap();
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || terminalHasFocus()) {
      return;
    }
    const pressed = shortcutPressed(keyPressOf(event), keymap);
    if (pressed === null || !yieldsToTerminal(pressed, keymap)) {
      return;
    }
    event.preventDefault();
    if (!event.repeat) {
      const { id } = pressed.shortcut;
      trackActivity({ kind: "shortcut", name: id });
      chooseShortcut(id);
    }
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      press(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
}

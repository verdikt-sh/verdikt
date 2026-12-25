import { SHORTCUTS } from "@repo/sdk/electron-bridge";

import { type Setting, settingsOf } from "~/features/settings/lib/setting";
import { shortcutKeys } from "~/lib/shortcut-keys";

export type RegisteredShortcut = (typeof SHORTCUTS)[number];

export function shortcutsOn(
  platform: string | null,
): readonly RegisteredShortcut[] {
  return SHORTCUTS.filter(
    ({ id }) => platform === null || shortcutKeys(id, platform).length > 0,
  );
}

export function shortcutSettings(platform: string | null): Setting[] {
  return Object.values(
    settingsOf(
      "shortcuts",
      Object.fromEntries(
        shortcutsOn(platform).map(({ id, label }) => [
          shortcutSettingId(id),
          { title: label, words: "shortcut key" },
        ]),
      ),
    ),
  );
}

export function shortcutSettingId(id: string): string {
  return `shortcut-${id}`;
}

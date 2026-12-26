import type { ShortcutId } from "@repo/sdk/electron-bridge";

import { type Setting, settingsOf } from "~/features/settings/lib/setting";
import { listedOn } from "~/features/settings/lib/shortcut-changes";

export function shortcutSettings(platform: string | null): Setting[] {
  return Object.values(
    settingsOf(
      "shortcuts",
      Object.fromEntries(
        listedOn(platform ?? "").map(({ id, label }) => [
          shortcutSettingId(id),
          { title: label, words: "shortcut key" },
        ]),
      ),
    ),
  );
}

export function shortcutSettingId(id: ShortcutId): string {
  return `shortcut-${id}`;
}

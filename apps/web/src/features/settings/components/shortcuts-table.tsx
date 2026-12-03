import type { SHORTCUTS } from "@repo/sdk/electron-bridge";

import { Card } from "~/components/ui/card";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { shortcutKeys } from "~/lib/shortcut-keys";

type RegisteredShortcut = (typeof SHORTCUTS)[number];

type ShortcutsTableProps = {
  shortcuts: readonly RegisteredShortcut[];
  platform: string | null;
};

export function ShortcutsTable({ shortcuts, platform }: ShortcutsTableProps) {
  return (
    <Card size="list">
      <ul aria-label="Shortcuts" className="divide-y">
        {shortcuts
          .filter(
            (shortcut) =>
              platform === null ||
              shortcutKeys(shortcut.id, platform).length > 0,
          )
          .map((shortcut) => (
            <li
              key={shortcut.id}
              className="flex min-h-10 items-center gap-3 px-4 py-2 text-body"
            >
              <span className="flex-1">{shortcut.label}</span>
              <span className="flex min-w-24 justify-end">
                {platform !== null && (
                  <KbdGroup>
                    {shortcutKeys(shortcut.id, platform).map((key) => (
                      <Kbd key={key}>{key}</Kbd>
                    ))}
                  </KbdGroup>
                )}
              </span>
            </li>
          ))}
      </ul>
    </Card>
  );
}

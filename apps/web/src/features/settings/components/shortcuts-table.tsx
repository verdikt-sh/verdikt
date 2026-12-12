import type { ShortcutId, SHORTCUTS } from "@repo/sdk/electron-bridge";
import { Fragment } from "react";

import { Card } from "~/components/ui/card";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { shortcutChords, shortcutKeys } from "~/lib/shortcut-keys";

type RegisteredShortcut = (typeof SHORTCUTS)[number];

type ShortcutsTableProps = {
  shortcuts: readonly RegisteredShortcut[];
  platform: string | null;
};

const MACOS_NOTES: Partial<Record<ShortcutId, string>> = {
  "go-to-tab":
    "macOS keeps these keys while Mission Control uses them to switch desktops.",
};

function ShortcutNote({ text }: { text: string | null }) {
  return text === null ? null : (
    <span className="block text-note-muted">{text}</span>
  );
}

function noteOn(id: ShortcutId, platform: string | null): string | null {
  return platform === "darwin" ? (MACOS_NOTES[id] ?? null) : null;
}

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
              <span className="flex-1">
                {shortcut.label}
                <ShortcutNote text={noteOn(shortcut.id, platform)} />
              </span>
              <span className="flex min-w-24 items-center justify-end gap-2">
                {platform !== null &&
                  shortcutChords(shortcut.id, platform).map((keys, index) => (
                    <Fragment key={keys.join("")}>
                      {index > 0 && <span className="text-note-muted">or</span>}
                      <KbdGroup>
                        {keys.map((key) => (
                          <Kbd key={key}>{key}</Kbd>
                        ))}
                      </KbdGroup>
                    </Fragment>
                  ))}
              </span>
            </li>
          ))}
      </ul>
    </Card>
  );
}

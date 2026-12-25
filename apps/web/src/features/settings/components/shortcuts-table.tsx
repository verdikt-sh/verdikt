import type { ShortcutId } from "@repo/sdk/electron-bridge";
import { Fragment, useRef } from "react";

import { Card } from "~/components/ui/card";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { useFoundSetting } from "~/features/settings/hooks/use-found-setting";
import {
  type RegisteredShortcut,
  shortcutSettingId,
  shortcutsOn,
} from "~/features/settings/lib/shortcut-settings";
import { shortcutChords } from "~/lib/shortcut-keys";

type ShortcutsTableProps = {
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

function ShortcutRow({
  shortcut,
  platform,
}: {
  shortcut: RegisteredShortcut;
  platform: string | null;
}) {
  const row = useRef<HTMLLIElement>(null);
  const settingId = shortcutSettingId(shortcut.id);
  useFoundSetting(row, settingId);
  return (
    <li
      ref={row}
      data-setting={settingId}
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
  );
}

export function ShortcutsTable({ platform }: ShortcutsTableProps) {
  return (
    <Card size="list">
      <ul aria-label="Shortcuts" className="divide-y">
        {shortcutsOn(platform).map((shortcut) => (
          <ShortcutRow
            key={shortcut.id}
            shortcut={shortcut}
            platform={platform}
          />
        ))}
      </ul>
    </Card>
  );
}

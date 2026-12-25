import {
  type Keymap,
  overridesOn,
  SHORTCUT_GROUPS,
  type ShortcutId,
  type ShortcutOverrides,
} from "@repo/sdk/electron-bridge";
import { useState } from "react";

import { PageSection } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ShortcutRow } from "~/features/settings/components/shortcut-row";
import type { ShortcutEdit } from "~/features/settings/hooks/use-shortcut-edit";
import {
  isChanged,
  listedOn,
  shortcutMatches,
} from "~/features/settings/lib/shortcut-changes";

type ShortcutsListProps = {
  keymap: Keymap;
  overrides: ShortcutOverrides;
  edit: ShortcutEdit | null;
  onRecord: (id: ShortcutId) => void;
  onCancel: () => void;
  onReplace: () => void;
  onReset: (id: ShortcutId) => void;
  onResetAll: () => void;
};

export function ShortcutsList({
  keymap,
  overrides,
  edit,
  onRecord,
  onCancel,
  onReplace,
  onReset,
  onResetAll,
}: ShortcutsListProps) {
  const [query, setQuery] = useState("");
  const { platform } = keymap;
  const shown = listedOn(platform).filter((shortcut) =>
    shortcutMatches(shortcut, { query, keymap }),
  );
  const unchanged = Object.keys(overridesOn(platform, overrides)).length === 0;

  return (
    <>
      <div className="mb-6 flex items-center gap-2">
        <Input
          type="search"
          aria-label="Filter shortcuts"
          placeholder="Filter by name or key"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
        <Button
          variant="outline"
          aria-disabled={unchanged ? true : undefined}
          onClick={() => {
            if (!unchanged) onResetAll();
          }}
        >
          Reset all
        </Button>
      </div>
      {SHORTCUT_GROUPS.map((group) => {
        const rows = shown.filter((shortcut) => shortcut.group === group);
        return rows.length === 0 ? null : (
          <div key={group} className="mb-9">
            <PageSection title={group} titleRole="group">
              <ul
                aria-label={group}
                className="divide-y divide-border/60 border-t"
              >
                {rows.map((shortcut) => (
                  <ShortcutRow
                    key={shortcut.id}
                    shortcut={shortcut}
                    keymap={keymap}
                    edit={edit?.id === shortcut.id ? edit : null}
                    changed={isChanged(shortcut.id, { platform, overrides })}
                    onRecord={() => {
                      onRecord(shortcut.id);
                    }}
                    onCancel={onCancel}
                    onReplace={onReplace}
                    onReset={() => {
                      onReset(shortcut.id);
                    }}
                  />
                ))}
              </ul>
            </PageSection>
          </div>
        );
      })}
      {shown.length === 0 && (
        <p role="status" className="py-10 text-center text-body-muted">
          No shortcut matches.
        </p>
      )}
    </>
  );
}

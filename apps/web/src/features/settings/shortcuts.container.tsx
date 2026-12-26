import { keymapOf, type ShortcutChanges } from "@repo/sdk/electron-bridge";

import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ShortcutsList } from "~/features/settings/components/shortcuts-list";
import { useShortcutEdit } from "~/features/settings/hooks/use-shortcut-edit";
import { hostPlatform } from "~/lib/host";
import { notifySaveRefused } from "~/lib/notify";

function EditableShortcuts({ changes }: { changes: ShortcutChanges }) {
  const savePreference = useSavePreference(notifySaveRefused);
  const keymap = keymapOf(hostPlatform ?? "", changes);
  const { edit, start, cancel, replace, reset, resetAll } = useShortcutEdit({
    keymap,
    changes,
    onChange: (value) => {
      savePreference({ name: "shortcuts", value });
    },
  });
  return (
    <ShortcutsList
      keymap={keymap}
      changes={changes}
      edit={edit}
      onRecord={start}
      onCancel={cancel}
      onReplace={replace}
      onReset={reset}
      onResetAll={resetAll}
    />
  );
}

export function ShortcutsContainer() {
  const preferences = usePreferences();
  if (preferences.data === undefined) {
    return null;
  }
  return (
    <Page>
      <PageHeader
        title="Shortcuts"
        description="Click a shortcut to change it. Delete clears it, Esc cancels."
      />
      <EditableShortcuts changes={preferences.data.shortcuts} />
    </Page>
  );
}

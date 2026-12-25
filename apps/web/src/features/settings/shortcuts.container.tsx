import { keymapOf, type ShortcutOverrides } from "@repo/sdk/electron-bridge";

import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ShortcutsList } from "~/features/settings/components/shortcuts-list";
import { useShortcutEdit } from "~/features/settings/hooks/use-shortcut-edit";
import { hostPlatform } from "~/lib/host";
import { notifySaveRefused } from "~/lib/notify";

function EditableShortcuts({ overrides }: { overrides: ShortcutOverrides }) {
  const savePreference = useSavePreference(notifySaveRefused);
  const keymap = keymapOf(hostPlatform ?? "", overrides);
  const { edit, start, cancel, replace, reset, resetAll } = useShortcutEdit({
    keymap,
    overrides,
    onChange: (value) => {
      savePreference({ name: "shortcuts", value });
    },
  });
  return (
    <ShortcutsList
      keymap={keymap}
      overrides={overrides}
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
      <EditableShortcuts overrides={preferences.data.shortcuts} />
    </Page>
  );
}

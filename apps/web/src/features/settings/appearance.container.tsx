import type { Theme } from "@repo/sdk";

import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ThemeCards } from "~/features/settings/components/theme-cards";
import { notifySaveRefused } from "~/lib/notify";

export function AppearanceContainer() {
  const preferences = usePreferences();
  const savePreference = useSavePreference(notifySaveRefused);

  const save = (theme: Theme): void => {
    savePreference({ name: "theme", value: theme });
  };

  if (preferences.data === undefined) {
    return null;
  }
  return (
    <Page>
      <PageHeader
        title="Appearance"
        description="Verdikt follows the system by default. The terminal follows the same theme."
      />
      <ThemeCards theme={preferences.data.theme} onChange={save} />
    </Page>
  );
}

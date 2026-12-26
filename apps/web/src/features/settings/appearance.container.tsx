import type { Preferences } from "@repo/sdk";
import { THEMES } from "@repo/sdk/themes";
import { useState } from "react";

import { usePickTheme, useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingChoice } from "~/features/settings/components/setting-line";
import { ThemeSample } from "~/features/settings/components/theme-sample";
import type { Theme } from "~/features/settings/components/theme-scope";
import { ThemeTiles } from "~/features/settings/components/theme-tiles";
import { APPEARANCE_SETTINGS } from "~/features/settings/lib/appearance-settings";
import { usePageTheme } from "~/hooks/use-page-theme";
import { notifySaveRefused } from "~/lib/notify";

const SECTIONS = {
  light: { mode: "light", setting: APPEARANCE_SETTINGS["light-theme"] },
  dark: { mode: "dark", setting: APPEARANCE_SETTINGS["dark-theme"] },
} as const;

const MODES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

function usedIn(preferences: Preferences, mode: Theme["mode"]) {
  if (preferences.theme !== "system" && preferences.theme !== mode) {
    return null;
  }
  return mode === "dark" ? preferences.darkTheme : preferences.lightTheme;
}

export function AppearanceContainer() {
  const preferences = usePreferences().data;
  const save = useSavePreference(notifySaveRefused);
  const pickTheme = usePickTheme(notifySaveRefused);
  const shownId = usePageTheme();
  const shown = THEMES.find(({ id }) => id === shownId) ?? THEMES[0];
  const [previewed, setPreviewed] = useState<Theme | null>(null);
  const [first] = useState(shown.mode);

  if (preferences === undefined) {
    return null;
  }

  const sections =
    first === "dark"
      ? [SECTIONS.dark, SECTIONS.light]
      : [SECTIONS.light, SECTIONS.dark];

  return (
    <Page>
      <PageHeader title="Appearance" />
      <div
        data-testid="theme-sample"
        className="top-0 z-10 -mx-2 bg-background px-2 pt-1 pb-4 [@media(min-height:40rem)]:sticky"
      >
        <ThemeSample theme={previewed ?? shown} />
      </div>
      <div className="[@media(min-height:40rem)]:[&_:is(button,[data-setting])]:scroll-mt-72">
        <div className="mb-9 border-y">
          <SettingChoice
            setting={APPEARANCE_SETTINGS.mode}
            detail="System follows your computer's light or dark setting."
            value={preferences.theme}
            options={MODES}
            onValueChange={(value) => {
              save({ name: "theme", value });
            }}
          />
        </div>
        {sections.map(({ mode, setting }) => (
          <SettingGroup key={mode} setting={setting}>
            <div className="pt-4">
              <ThemeTiles
                mode={mode}
                used={usedIn(preferences, mode)}
                onPick={({ id }) => {
                  pickTheme({ theme: id });
                }}
                onPreview={setPreviewed}
              />
            </div>
          </SettingGroup>
        ))}
      </div>
    </Page>
  );
}

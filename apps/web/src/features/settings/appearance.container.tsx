import type { Preferences } from "@repo/sdk";
import { THEMES } from "@repo/sdk/themes";
import { useId, useState } from "react";

import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader, PageSection } from "~/components/app-shell/page";
import { ModeChoice } from "~/features/settings/components/mode-choice";
import { ThemeSample } from "~/features/settings/components/theme-sample";
import type { Theme } from "~/features/settings/components/theme-scope";
import { ThemeTiles } from "~/features/settings/components/theme-tiles";
import { usePageTheme } from "~/hooks/use-page-theme";
import { notifySaveRefused } from "~/lib/notify";

const SECTIONS = {
  light: { mode: "light", title: "Light theme" },
  dark: { mode: "dark", title: "Dark theme" },
} as const;

function usedIn(preferences: Preferences, mode: Theme["mode"]) {
  if (preferences.theme !== "system" && preferences.theme !== mode) {
    return null;
  }
  return mode === "dark" ? preferences.darkTheme : preferences.lightTheme;
}

export function AppearanceContainer() {
  const modeId = useId();
  const preferences = usePreferences().data;
  const save = useSavePreference(notifySaveRefused);
  const shownId = usePageTheme();
  const shown = THEMES.find(({ id }) => id === shownId) ?? THEMES[0];
  const [previewed, setPreviewed] = useState<Theme | null>(null);
  const [first] = useState(shown.mode);

  if (preferences === undefined) {
    return null;
  }

  const pick = (theme: Theme): void => {
    if (theme.mode === "dark") {
      save({ name: "darkTheme", value: theme.id });
    } else {
      save({ name: "lightTheme", value: theme.id });
    }
    if (preferences.theme !== "system" && preferences.theme !== theme.mode) {
      save({ name: "theme", value: theme.mode });
    }
  };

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
      <div className="mb-9 flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-y py-2">
        <div className="min-w-0">
          <div id={modeId} className="text-item">
            Mode
          </div>
          <div className="mt-0.5 text-item-detail-muted">
            System follows your computer&apos;s light or dark setting.
          </div>
        </div>
        <ModeChoice
          mode={preferences.theme}
          labelledBy={modeId}
          onChange={(value) => {
            save({ name: "theme", value });
          }}
        />
      </div>
      <div className="space-y-9">
        {sections.map(({ mode, title }) => (
          <PageSection key={mode} title={title} titleRole="group">
            <div className="border-t pt-4">
              <ThemeTiles
                mode={mode}
                used={usedIn(preferences, mode)}
                onPick={pick}
                onPreview={setPreviewed}
              />
            </div>
          </PageSection>
        ))}
      </div>
    </Page>
  );
}

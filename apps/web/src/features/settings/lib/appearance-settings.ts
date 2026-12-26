import { THEMES } from "@repo/sdk/themes";

import { settingsOf } from "~/features/settings/lib/setting";

function namesOf(mode: (typeof THEMES)[number]["mode"]): string {
  return THEMES.filter((theme) => theme.mode === mode)
    .map(({ label }) => label)
    .join(" ");
}

export const APPEARANCE_SETTINGS = settingsOf("appearance", {
  mode: { title: "Mode", words: "theme system light dark" },
  "light-theme": {
    title: "Light theme",
    words: `colours colors ${namesOf("light")}`,
  },
  "dark-theme": {
    title: "Dark theme",
    words: `colours colors ${namesOf("dark")}`,
  },
});

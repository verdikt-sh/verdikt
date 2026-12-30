import {
  SETTINGS_SECTION_GROUPS,
  SETTINGS_SECTION_LABELS,
  type SettingsLink,
  type SettingsSection,
  settingsPath,
} from "~/lib/settings-section";

export type Setting = {
  id: string;
  title: string;
  words: string;
  page: string;
  link: SettingsLink;
};

type SettingEntry = { title: string; words?: string };

export function sectionPage(section: SettingsSection): {
  page: string;
  link: SettingsLink;
} {
  return {
    page: SETTINGS_SECTION_GROUPS[section] ?? SETTINGS_SECTION_LABELS[section],
    link: { to: settingsPath(section) },
  };
}

export function settingsOf<Id extends string>(
  section: SettingsSection,
  entries: Record<Id, SettingEntry>,
): Record<Id, Setting>;
export function settingsOf(
  section: SettingsSection,
  entries: Record<string, SettingEntry>,
): Record<string, Setting> {
  return Object.fromEntries(
    Object.entries(entries).map(([id, { title, words = "" }]) => [
      id,
      { id, title, words, ...sectionPage(section) },
    ]),
  );
}

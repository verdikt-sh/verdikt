import type { SettingsSection } from "~/lib/settings-section";

export type Setting = {
  id: string;
  section: SettingsSection;
  title: string;
  words: string;
};

type SettingEntry = { title: string; words?: string };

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
      { id, section, title, words },
    ]),
  );
}

import {
  ADDITION_SETTINGS,
  AGENT_SETTINGS,
  SPACE_ACCOUNT_SETTINGS,
} from "~/features/settings/lib/agent-settings";
import { APPEARANCE_SETTINGS } from "~/features/settings/lib/appearance-settings";
import { GENERAL_SETTINGS } from "~/features/settings/lib/general-settings";
import {
  NOTIFICATION_SETTINGS,
  ORGANISATION_NOTIFICATION_SETTINGS,
} from "~/features/settings/lib/notification-settings";
import { SCRIPT_SETTINGS } from "~/features/settings/lib/script-settings";
import { type Setting, sectionPage } from "~/features/settings/lib/setting";
import { shortcutSettings } from "~/features/settings/lib/shortcut-settings";
import { search } from "~/lib/match";
import {
  organisationPages,
  SETTINGS_SECTION_LABELS,
  SETTINGS_SECTION_WORDS,
  SETTINGS_SECTIONS,
  type SettingsOrganisation,
} from "~/lib/settings-section";

export type SearchScope = {
  platform: string | null;
  organisations: readonly SettingsOrganisation[];
  severalAccounts: boolean;
  absent: readonly string[];
};

const PAGE = "page-";

export function opensAtTop({ id }: Setting): boolean {
  return id.startsWith(PAGE);
}

function sectionPages(): Setting[] {
  return SETTINGS_SECTIONS.map((section) => ({
    id: `${PAGE}${section}`,
    title: SETTINGS_SECTION_LABELS[section],
    words: SETTINGS_SECTION_WORDS[section],
    ...sectionPage(section),
  }));
}

function organisationSettings(organisation: SettingsOrganisation): Setting[] {
  return organisationPages(organisation).map(
    ({ page, label, link, words }) => ({
      id: `${PAGE}${page}-${organisation.orgId}`,
      title: label,
      words,
      page: organisation.name,
      link,
    }),
  );
}

export function searchableSettings({
  platform,
  organisations,
  severalAccounts,
  absent,
}: SearchScope): readonly Setting[] {
  const inOrganisation = organisations.length > 0;
  return [
    ...Object.values(GENERAL_SETTINGS),
    ...Object.values(APPEARANCE_SETTINGS),
    ...Object.values(NOTIFICATION_SETTINGS),
    ...(inOrganisation
      ? Object.values(ORGANISATION_NOTIFICATION_SETTINGS)
      : []),
    ...shortcutSettings(platform),
    ...Object.values(AGENT_SETTINGS),
    ...(severalAccounts ? Object.values(SPACE_ACCOUNT_SETTINGS) : []),
    ...Object.values(ADDITION_SETTINGS),
    ...Object.values(SCRIPT_SETTINGS),
    ...sectionPages(),
    ...organisations.flatMap(organisationSettings),
  ].filter(({ id }) => !absent.includes(id));
}

export function settingsMatching(
  settings: readonly Setting[],
  query: string,
): Setting[] {
  return search(
    {
      cap: settings.length,
      rows: settings,
      candidate: ({ title, words }) => ({ name: title, context: words }),
      favoured: () => false,
      activity: () => 0,
    },
    query,
  ).hits.map(({ row }) => row);
}

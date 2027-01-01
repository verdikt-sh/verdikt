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
import type { Setting } from "~/features/settings/lib/setting";
import { shortcutSettings } from "~/features/settings/lib/shortcut-settings";
import {
  SHARED_STORAGE_SETTINGS,
  STORAGE_SETTINGS,
} from "~/features/settings/lib/storage-settings";
import { search } from "~/lib/match";
import {
  SETTINGS_SECTION_LABELS,
  SETTINGS_SECTION_WORDS,
  SETTINGS_SECTIONS,
} from "~/lib/settings-section";

export type SearchScope = {
  platform: string | null;
  organization: string;
  inOrganisation: boolean;
  severalAccounts: boolean;
  absent: readonly string[];
};

function pageId(section: Setting["section"]): string {
  return `page-${section}`;
}

export function opensAtTop({ id, section }: Setting): boolean {
  return id === pageId(section);
}

function pages(organization: string): Setting[] {
  return SETTINGS_SECTIONS.map((section) => ({
    id: pageId(section),
    section,
    title: SETTINGS_SECTION_LABELS[section],
    words:
      section === "organization"
        ? `${organization} ${SETTINGS_SECTION_WORDS[section]}`
        : SETTINGS_SECTION_WORDS[section],
  }));
}

export function searchableSettings({
  platform,
  organization,
  inOrganisation,
  severalAccounts,
  absent,
}: SearchScope): readonly Setting[] {
  return [
    ...Object.values(GENERAL_SETTINGS),
    ...Object.values(APPEARANCE_SETTINGS),
    ...Object.values(NOTIFICATION_SETTINGS),
    ...(inOrganisation
      ? Object.values(ORGANISATION_NOTIFICATION_SETTINGS)
      : []),
    ...shortcutSettings(platform),
    ...Object.values(STORAGE_SETTINGS),
    ...(inOrganisation ? Object.values(SHARED_STORAGE_SETTINGS) : []),
    ...Object.values(AGENT_SETTINGS),
    ...(severalAccounts ? Object.values(SPACE_ACCOUNT_SETTINGS) : []),
    ...Object.values(ADDITION_SETTINGS),
    ...Object.values(SCRIPT_SETTINGS),
    ...pages(organization).filter(
      ({ section }) => inOrganisation || section !== "server-storage",
    ),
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

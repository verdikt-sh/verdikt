import type { SecretSpace } from "@repo/sdk";

import { AGENT_SEARCH_WORDS } from "~/lib/agents";

export const SETTINGS_SECTIONS = [
  "general",
  "appearance",
  "notifications",
  "shortcuts",
  "agents",
  "open-in",
  "scripts",
  "organizations",
  "common-secrets",
  "personal-secrets",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

const SETTINGS_PATHS = {
  general: "/settings/general",
  appearance: "/settings/appearance",
  notifications: "/settings/notifications",
  shortcuts: "/settings/shortcuts",
  agents: "/settings/agents",
  "open-in": "/settings/open-in",
  scripts: "/settings/scripts",
  organizations: "/settings/organizations",
  "common-secrets": "/settings/common/secrets",
  "personal-secrets": "/settings/personal/secrets",
} as const satisfies Record<SettingsSection, `/settings/${string}`>;

export type SettingsSectionPath = (typeof SETTINGS_PATHS)[SettingsSection];

const ORGANISATION_PATHS = {
  organization: "/settings/organizations/$orgId",
  secrets: "/settings/organizations/$orgId/secrets",
} as const;

type OrganisationPage = keyof typeof ORGANISATION_PATHS;

type OrganisationLink = {
  to: (typeof ORGANISATION_PATHS)[OrganisationPage];
  params: { orgId: string };
};

export type SettingsLink = { to: SettingsSectionPath } | OrganisationLink;

export type SecretsPageSpace = Exclude<SecretSpace, { taskId: string | null }>;

export type SettingsOrganisation = { orgId: string; name: string };

export type OrganisationPageEntry = {
  page: OrganisationPage;
  label: string;
  link: SettingsLink;
  words: string;
};

export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  general: "General",
  appearance: "Appearance",
  notifications: "Notifications",
  shortcuts: "Shortcuts",
  agents: "Agents",
  "open-in": "Open in",
  scripts: "Scripts",
  organizations: "Organizations",
  "common-secrets": "Secrets",
  "personal-secrets": "Secrets",
};

export const SETTINGS_GROUP_LABELS = {
  "all-organizations": "All organizations",
  personal: "Personal",
} as const;

export const SETTINGS_SECTION_GROUPS: Partial<Record<SettingsSection, string>> =
  {
    "common-secrets": SETTINGS_GROUP_LABELS["all-organizations"],
    "personal-secrets": SETTINGS_GROUP_LABELS.personal,
  };

const SECRETS_WORDS = "token key environment keychain";

const ORGANIZATION_WORDS =
  "members invite devices server sync disconnect account";

export const SETTINGS_SECTION_WORDS: Record<SettingsSection, string> = {
  general: "about version licence license updates reports",
  appearance: "theme system light dark mode",
  notifications: "alerts test",
  shortcuts: "keyboard keys",
  agents: `${AGENT_SEARCH_WORDS} effort instructions text given`,
  "open-in": "default editor finder terminal command",
  scripts: "launch teardown trust port worktree",
  organizations: "join connect access link export organization",
  "common-secrets": `${SECRETS_WORDS} common every all organizations`,
  "personal-secrets": `${SECRETS_WORDS} personal`,
};

export const SPACE_ACCOUNTS_ID = "space-accounts";

const MOVED_SECTIONS: ReadonlyMap<string, SettingsSection> = new Map([
  ["about", "general"],
  ["reports", "general"],
  ["claude-code", "agents"],
  ["editor", "open-in"],
]);

const ORG_ID_SEGMENT = "$orgId";

const SECTION_PATHS: ReadonlySet<string> = new Set(
  Object.values(SETTINGS_PATHS),
);

let lastVisited: string = SETTINGS_PATHS.general;

export function lastSettingsPage(): string {
  return lastVisited;
}

function matchesOrganisationPath(template: string, pathname: string): boolean {
  const expected = template.split("/");
  const segments = pathname.split("/");
  return (
    segments.length === expected.length &&
    expected.every((segment, at) =>
      segment === ORG_ID_SEGMENT
        ? (segments[at] ?? "").length > 0
        : segment === segments[at],
    )
  );
}

export function isSettingsPage(pathname: string): boolean {
  return (
    SECTION_PATHS.has(pathname) ||
    Object.values(ORGANISATION_PATHS).some((template) =>
      matchesOrganisationPath(template, pathname),
    )
  );
}

export function rememberSettingsPage(pathname: string): void {
  if (isSettingsPage(pathname)) {
    lastVisited = pathname;
  }
}

export function settingsPath<Section extends SettingsSection>(
  section: Section,
): (typeof SETTINGS_PATHS)[Section] {
  return SETTINGS_PATHS[section];
}

function organisationPageLink(
  page: OrganisationPage,
  orgId: string,
): OrganisationLink {
  return { to: ORGANISATION_PATHS[page], params: { orgId } };
}

export function organisationLink(orgId: string): SettingsLink {
  return organisationPageLink("organization", orgId);
}

export function secretsLink(space: SecretsPageSpace): SettingsLink {
  if ("common" in space) {
    return { to: SETTINGS_PATHS["common-secrets"] };
  }
  return space.space === null
    ? { to: SETTINGS_PATHS["personal-secrets"] }
    : organisationPageLink("secrets", space.space);
}

export function organisationPages({
  orgId,
  name,
}: SettingsOrganisation): readonly OrganisationPageEntry[] {
  return [
    {
      page: "organization",
      label: "Organization",
      link: organisationPageLink("organization", orgId),
      words: `${name} organization ${ORGANIZATION_WORDS}`,
    },
    {
      page: "secrets",
      label: "Secrets",
      link: organisationPageLink("secrets", orgId),
      words: `${name} ${SECRETS_WORDS}`,
    },
  ];
}

export function movedSettingsSection(name: string): SettingsSection | null {
  return MOVED_SECTIONS.get(name) ?? null;
}

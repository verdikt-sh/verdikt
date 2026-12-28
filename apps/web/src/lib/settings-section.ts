import { AGENT_SEARCH_WORDS } from "~/lib/agents";
export const SETTINGS_SECTIONS = [
  "general",
  "appearance",
  "notifications",
  "shortcuts",
  "agents",
  "open-in",
  "scripts",
  "secrets",
  "organization",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  general: "General",
  appearance: "Appearance",
  notifications: "Notifications",
  shortcuts: "Shortcuts",
  agents: "Agents",
  "open-in": "Open in",
  scripts: "Scripts",
  secrets: "Secrets",
  organization: "Organization",
};

export const SETTINGS_SECTION_WORDS: Record<SettingsSection, string> = {
  general: "about version licence license updates reports",
  appearance: "theme system light dark mode",
  notifications: "alerts test",
  shortcuts: "keyboard keys",
  agents: `${AGENT_SEARCH_WORDS} effort instructions text given`,
  "open-in": "default editor finder terminal command",
  scripts: "launch teardown trust port worktree",
  secrets: "token key environment keychain",
  organization:
    "members invite join devices server sync connect disconnect export account",
};

export const SPACE_ACCOUNTS_ID = "space-accounts";

const MOVED_SECTIONS: ReadonlyMap<string, SettingsSection> = new Map([
  ["about", "general"],
  ["reports", "general"],
  ["claude-code", "agents"],
  ["editor", "open-in"],
]);

let lastVisited: SettingsSection = "general";

export function lastSettingsSection(): SettingsSection {
  return lastVisited;
}

export function rememberSettingsSection(section: SettingsSection): void {
  lastVisited = section;
}

export function settingsPath(
  section: SettingsSection,
): `/settings/${SettingsSection}` {
  return `/settings/${section}`;
}

export function settingsSectionAt(pathname: string): SettingsSection | null {
  return (
    SETTINGS_SECTIONS.find((section) => pathname === settingsPath(section)) ??
    null
  );
}

export function movedSettingsSection(name: string): SettingsSection | null {
  return MOVED_SECTIONS.get(name) ?? null;
}

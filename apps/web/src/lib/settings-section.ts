export const SETTINGS_SECTIONS = [
  "appearance",
  "editor",
  "shortcuts",
  "notifications",
  "reports",
  "scripts",
  "secrets",
  "claude-code",
  "agents",
  "organization",
  "about",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  appearance: "Appearance",
  editor: "Default editor",
  shortcuts: "Shortcuts",
  notifications: "Notifications",
  reports: "Reports",
  scripts: "Scripts",
  secrets: "Secrets",
  "claude-code": "Claude Code",
  agents: "Text given to agents",
  organization: "Organization",
  about: "About",
};

let lastVisited: SettingsSection = "organization";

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

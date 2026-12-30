import type { ShortcutId } from "@repo/sdk/electron-bridge";
import {
  Archive,
  FileTerminal,
  CalendarClock,
  ChartColumn,
  CloudOff,
  type LucideIcon,
  Settings,
  Workflow,
} from "lucide-react";

import {
  fixedSource,
  shortcutEnd,
  type Source,
} from "~/features/command-menu/lib/sources";
import {
  SETTINGS_SECTION_GROUPS,
  SETTINGS_SECTION_LABELS,
  SETTINGS_SECTION_WORDS,
  SETTINGS_SECTIONS,
  type SettingsSection,
  type SettingsSectionPath,
  settingsPath,
} from "~/lib/settings-section";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type PageRow = {
  id: string;
  title: string;
  context: string | null;
  icon: LucideIcon;
  to:
    | "/archived"
    | "/automations"
    | "/flows"
    | "/insights"
    | "/settings/organization/not-sent"
    | "/flows/tools"
    | "/settings"
    | SettingsSectionPath;
  shortcut: ShortcutId | null;
};

const ARCHIVED_PAGE: PageRow = {
  id: "page:archived",
  title: "Archived",
  context: null,
  icon: Archive,
  to: "/archived",
  shortcut: null,
};

const FLOWS_PAGE: PageRow = {
  id: "page:flows",
  title: "Flows",
  context: null,
  icon: Workflow,
  to: "/flows",
  shortcut: null,
};

const TOOLS_PAGE: PageRow = {
  id: "page:tools",
  title: "Tools",
  context: null,
  icon: FileTerminal,
  to: "/flows/tools",
  shortcut: null,
};

const AUTOMATIONS_PAGE: PageRow = {
  id: "page:automations",
  title: "Automations",
  context: null,
  icon: CalendarClock,
  to: "/automations",
  shortcut: null,
};

const INSIGHTS_PAGE: PageRow = {
  id: "page:insights",
  title: "Insights",
  context: null,
  icon: ChartColumn,
  to: "/insights",
  shortcut: null,
};

const COSTS_PAGE: PageRow = {
  ...INSIGHTS_PAGE,
  id: "page:insights/costs",
  title: "Costs",
};

const NOT_SENT_PAGE: PageRow = {
  id: "page:not-sent",
  title: UNSENT_TEXTS.mark,
  context: "sync errors offline retry",
  icon: CloudOff,
  to: "/settings/organization/not-sent",
  shortcut: null,
};

const SETTINGS_PAGE: PageRow = {
  id: "page:settings",
  title: "Settings",
  context: null,
  icon: Settings,
  to: "/settings",
  shortcut: "settings",
};

const RESTING_PAGES: readonly PageRow[] = [
  ARCHIVED_PAGE,
  SETTINGS_PAGE,
  FLOWS_PAGE,
  TOOLS_PAGE,
  AUTOMATIONS_PAGE,
  INSIGHTS_PAGE,
];

const PAGES: readonly PageRow[] = [...RESTING_PAGES, COSTS_PAGE, NOT_SENT_PAGE];

const SETTINGS_ROWS: readonly PageRow[] = SETTINGS_SECTIONS.map((section) => ({
  id: `page:settings/${section}`,
  title: settingsRowTitle(section),
  context: `Settings ${SETTINGS_SECTION_WORDS[section]}`,
  icon: Settings,
  to: settingsPath(section),
  shortcut: null,
}));

const NO_PAGES: readonly PageRow[] = [];

function settingsRowTitle(section: SettingsSection): string {
  const group = SETTINGS_SECTION_GROUPS[section];
  const label = SETTINGS_SECTION_LABELS[section];
  return group === undefined ? label : `${group} › ${label}`;
}

function pagesUnder(
  heading: string,
  pages: Pick<Parameters<typeof fixedSource<PageRow>>[0], "rows" | "resting">,
): Source<PageRow> {
  return fixedSource({
    ...pages,
    heading,
    cap: 4,
    candidate: ({ title, context }) => ({ name: title, context }),
    present: ({ row, nameMarks }) => ({
      id: row.id,
      icon: row.icon,
      name: { text: row.title, marks: nameMarks },
      context: null,
      end: shortcutEnd(row.shortcut),
      disabled: false,
      faded: false,
      run: ({ go }) => go({ to: row.to }),
    }),
  });
}

export const pagesSource = pagesUnder("Go to", {
  rows: PAGES,
  resting: RESTING_PAGES,
});

export const settingsSource = pagesUnder("Settings", {
  rows: SETTINGS_ROWS,
  resting: NO_PAGES,
});

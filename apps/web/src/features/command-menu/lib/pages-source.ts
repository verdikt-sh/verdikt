import type { ShortcutId } from "@repo/sdk/electron-bridge";
import {
  Archive,
  FileTerminal,
  CalendarClock,
  ChartColumn,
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
  SETTINGS_SECTION_LABELS,
  SETTINGS_SECTION_WORDS,
  SETTINGS_SECTIONS,
  type SettingsSection,
  settingsPath,
} from "~/lib/settings-section";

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
    | "/flows/tools"
    | "/settings"
    | `/settings/${SettingsSection}`;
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

const PAGES: readonly PageRow[] = [...RESTING_PAGES, COSTS_PAGE];

const SETTINGS_ROWS: readonly PageRow[] = SETTINGS_SECTIONS.map((section) => ({
  id: `page:settings/${section}`,
  title: SETTINGS_SECTION_LABELS[section],
  context: `Settings ${SETTINGS_SECTION_WORDS[section]}`,
  icon: Settings,
  to: settingsPath(section),
  shortcut: null,
}));

const NO_PAGES: readonly PageRow[] = [];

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

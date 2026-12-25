import type { ShortcutId } from "@repo/sdk/electron-bridge";
import { Archive, type LucideIcon, Settings, Workflow } from "lucide-react";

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
  words?: string;
  icon: LucideIcon;
  to: "/archived" | "/flows" | "/settings" | `/settings/${SettingsSection}`;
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
];

const PAGE_ROWS: readonly PageRow[] = [
  ...RESTING_PAGES,
  ...SETTINGS_SECTIONS.map((section) => ({
    id: `page:settings/${section}`,
    title: SETTINGS_SECTION_LABELS[section],
    context: "Settings",
    words: SETTINGS_SECTION_WORDS[section],
    icon: Settings,
    to: settingsPath(section),
    shortcut: null,
  })),
];

export const pagesSource: Source<PageRow> = fixedSource({
  heading: "Go to",
  cap: 4,
  rows: PAGE_ROWS,
  resting: RESTING_PAGES,
  candidate: ({ title, context, words }) => ({
    name: title,
    context: words === undefined ? context : `${context ?? ""} ${words}`,
  }),
  present: ({ row, nameMarks }) => ({
    id: row.id,
    icon: row.icon,
    name: { text: row.title, marks: nameMarks },
    context: row.context === null ? null : { text: row.context, marks: [] },
    end: shortcutEnd(row.shortcut),
    disabled: false,
    faded: false,
    run: ({ go }) => go({ to: row.to }),
  }),
});

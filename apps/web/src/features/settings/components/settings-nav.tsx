import { Link } from "@tanstack/react-router";
import {
  AppWindow,
  ArrowLeft,
  Bell,
  Bot,
  BuildingComplex,
  FileTerminal,
  HardDrive,
  Keyboard,
  KeyRound,
  Palette,
  Server,
  Settings2,
} from "lucide-react";

import { HistoryButtons } from "~/components/app-shell/history-buttons";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { SettingsSearch } from "~/features/settings/components/settings-search";
import type { Setting } from "~/features/settings/lib/setting";
import type { AppScreen } from "~/lib/app-screen";
import { hostPlatform } from "~/lib/host";
import {
  SETTINGS_SECTION_LABELS,
  type SettingsSection,
  settingsPath,
} from "~/lib/settings-section";

type NavItem = {
  section: SettingsSection;
  icon: React.ComponentType<{ "aria-hidden": "true" }>;
};

const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "You",
    items: [
      { section: "general", icon: Settings2 },
      { section: "appearance", icon: Palette },
      { section: "notifications", icon: Bell },
      { section: "shortcuts", icon: Keyboard },
      { section: "storage", icon: HardDrive },
    ],
  },
  {
    label: "Work",
    items: [
      { section: "agents", icon: Bot },
      { section: "open-in", icon: AppWindow },
      { section: "scripts", icon: FileTerminal },
      { section: "secrets", icon: KeyRound },
    ],
  },
  {
    label: "Organization",
    items: [
      { section: "organization", icon: BuildingComplex },
      { section: "server-storage", icon: Server },
    ],
  },
];

const NONE_ABSENT: readonly string[] = [];

type SettingsNavProps = {
  back: AppScreen;
  organization: string;
  inOrganisation: boolean;
  severalAccounts?: boolean;
  absent?: readonly string[];
  platform?: string | null;
  onFind: (setting: Setting) => void;
};

function shownItems(
  items: readonly NavItem[],
  inOrganisation: boolean,
): readonly NavItem[] {
  return items.filter(
    ({ section }) => inOrganisation || section !== "server-storage",
  );
}

function BackToApp({ back }: { back: AppScreen }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button asChild variant="sidebar-nav-muted" size="nav-row">
          <Link to={back.to} search={back.search} aria-label="Back to app">
            <ArrowLeft aria-hidden="true" />
            Back
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">
        <span>Back to app</span>
        <ShortcutHint id="close" />
      </TooltipContent>
    </Tooltip>
  );
}

export function SettingsNav({
  back,
  organization,
  inOrganisation,
  severalAccounts = false,
  absent = NONE_ABSENT,
  platform = hostPlatform,
  onFind,
}: SettingsNavProps) {
  return (
    <aside
      aria-label="Settings sections"
      className="flex w-full shrink-0 flex-col border-b border-sidebar-border bg-sidebar text-sidebar-foreground sm:h-full sm:w-56 sm:border-r sm:border-b-0"
    >
      <div className="app-drag flex h-11 shrink-0 items-center pl-window-controls-3">
        <HistoryButtons />
      </div>
      <div className="flex px-2">
        <BackToApp back={back} />
      </div>
      <nav
        aria-label="Settings"
        className="flex min-h-0 flex-col overflow-y-auto px-2 pb-3"
      >
        <SettingsSearch
          scope={{
            platform,
            organization,
            inOrganisation,
            severalAccounts,
            absent,
          }}
          onFind={onFind}
        >
          {GROUPS.map((group) => (
            <div
              key={group.label}
              role="group"
              aria-label={group.label}
              className="flex flex-col"
            >
              <div
                aria-hidden="true"
                className="px-2 pt-5 pb-1 text-menu-label-muted"
              >
                {group.label}
              </div>
              {shownItems(group.items, inOrganisation).map(
                ({ section, icon: Icon }) => (
                  <Button
                    key={section}
                    asChild
                    variant="sidebar-nav"
                    size="nav-row"
                  >
                    <Link to={settingsPath(section)}>
                      <Icon aria-hidden="true" />
                      <span className="truncate">
                        {section === "organization"
                          ? organization
                          : SETTINGS_SECTION_LABELS[section]}
                      </span>
                    </Link>
                  </Button>
                ),
              )}
            </div>
          ))}
        </SettingsSearch>
      </nav>
    </aside>
  );
}

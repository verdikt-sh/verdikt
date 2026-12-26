import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Bell,
  Bug,
  BuildingComplex,
  CodeXml,
  FileTerminal,
  Info,
  Keyboard,
  KeyRound,
  MessageSquareText,
  Sparkles,
  SunMoon,
} from "lucide-react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { AppScreen } from "~/lib/app-screen";
import {
  SETTINGS_SECTION_LABELS,
  type SettingsSection,
  settingsPath,
} from "~/lib/settings-section";

type NavItem = {
  section: SettingsSection;
  icon: React.ComponentType<{ "aria-hidden": "true" }>;
};

type NavGroup = { label: string; items: NavItem[] };

const GROUPS: NavGroup[] = [
  {
    label: "Preferences",
    items: [
      { section: "appearance", icon: SunMoon },
      { section: "editor", icon: CodeXml },
      { section: "shortcuts", icon: Keyboard },
      { section: "notifications", icon: Bell },
      { section: "reports", icon: Bug },
    ],
  },
  {
    label: "Agents",
    items: [
      { section: "scripts", icon: FileTerminal },
      { section: "secrets", icon: KeyRound },
      { section: "claude-code", icon: Sparkles },
      { section: "agents", icon: MessageSquareText },
    ],
  },
  {
    label: "Workspace",
    items: [
      { section: "organization", icon: BuildingComplex },
      { section: "about", icon: Info },
    ],
  },
];

function BackToApp({ back }: { back: AppScreen }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button asChild variant="sidebar-nav-muted" size="nav-row">
          <Link to={back.to} search={back.search}>
            <ArrowLeft aria-hidden="true" />
            Back to app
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

export function SettingsNav({ back }: { back: AppScreen }) {
  return (
    <aside
      aria-label="Settings sections"
      className="flex w-full shrink-0 flex-col border-b border-sidebar-border bg-sidebar text-sidebar-foreground sm:h-full sm:w-60 sm:border-r sm:border-b-0"
    >
      <div className="app-drag h-11 shrink-0" />
      <div className="flex px-2">
        <BackToApp back={back} />
      </div>
      <nav aria-label="Settings" className="flex flex-col px-2 pb-3">
        {GROUPS.map((group) => (
          <div
            key={group.label}
            role="group"
            aria-label={group.label}
            className="flex flex-col"
          >
            <div
              aria-hidden="true"
              className="px-2 pt-4 pb-1 text-menu-label-muted"
            >
              {group.label}
            </div>
            {group.items.map(({ section, icon: Icon }) => (
              <Button
                key={section}
                asChild
                variant="sidebar-nav"
                size="nav-row"
              >
                <Link to={settingsPath(section)}>
                  <Icon aria-hidden="true" />
                  {SETTINGS_SECTION_LABELS[section]}
                </Link>
              </Button>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}

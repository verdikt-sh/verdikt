import { Link } from "@tanstack/react-router";
import {
  AppWindow,
  ArrowLeft,
  Bell,
  Bot,
  Building2,
  BuildingComplex,
  FileTerminal,
  Keyboard,
  KeyRound,
  Palette,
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
  type OrganisationPageEntry,
  organisationPages,
  SETTINGS_GROUP_LABELS,
  SETTINGS_SECTION_LABELS,
  type SettingsLink,
  type SettingsOrganisation,
  type SettingsSection,
  settingsPath,
} from "~/lib/settings-section";

type NavItem = {
  label: string;
  link: SettingsLink;
  icon: React.ComponentType<{ "aria-hidden": "true" }>;
};

type NavGroup = { key: string; label: string; items: NavItem[] };

const ORGANISATION_PAGE_ICONS: Record<
  OrganisationPageEntry["page"],
  NavItem["icon"]
> = {
  organization: Building2,
  secrets: KeyRound,
};

const NONE_ABSENT: readonly string[] = [];

type SettingsNavProps = {
  back: AppScreen;
  organisations: readonly SettingsOrganisation[];
  severalAccounts?: boolean;
  absent?: readonly string[];
  platform?: string | null;
  onFind: (setting: Setting) => void;
};

function sectionItem(section: SettingsSection, icon: NavItem["icon"]): NavItem {
  return {
    label: SETTINGS_SECTION_LABELS[section],
    link: { to: settingsPath(section) },
    icon,
  };
}

const GENERAL_GROUPS: readonly NavGroup[] = [
  {
    key: "you",
    label: "You",
    items: [
      sectionItem("general", Settings2),
      sectionItem("appearance", Palette),
      sectionItem("notifications", Bell),
      sectionItem("shortcuts", Keyboard),
    ],
  },
  {
    key: "work",
    label: "Work",
    items: [
      sectionItem("agents", Bot),
      sectionItem("open-in", AppWindow),
      sectionItem("scripts", FileTerminal),
    ],
  },
  {
    key: "all-organizations",
    label: SETTINGS_GROUP_LABELS["all-organizations"],
    items: [
      sectionItem("organizations", BuildingComplex),
      sectionItem("common-secrets", KeyRound),
    ],
  },
];

const PERSONAL_GROUP: NavGroup = {
  key: "personal",
  label: SETTINGS_GROUP_LABELS.personal,
  items: [sectionItem("personal-secrets", KeyRound)],
};

function organisationGroup(organisation: SettingsOrganisation): NavGroup {
  return {
    key: `organization-${organisation.orgId}`,
    label: organisation.name,
    items: organisationPages(organisation).map(({ page, label, link }) => ({
      label,
      link,
      icon: ORGANISATION_PAGE_ICONS[page],
    })),
  };
}

function settingsGroups(
  organisations: readonly SettingsOrganisation[],
): readonly NavGroup[] {
  return [
    ...GENERAL_GROUPS,
    ...organisations.map(organisationGroup),
    PERSONAL_GROUP,
  ];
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
  organisations,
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
            organisations,
            severalAccounts,
            absent,
          }}
          onFind={onFind}
        >
          {settingsGroups(organisations).map((group) => (
            <div
              key={group.key}
              role="group"
              aria-label={group.label}
              className="flex flex-col"
            >
              <div
                aria-hidden="true"
                className="truncate px-2 pt-5 pb-1 text-menu-label-muted"
              >
                {group.label}
              </div>
              {group.items.map(({ label, link, icon: Icon }) => (
                <Button
                  key={link.to}
                  asChild
                  variant="sidebar-nav"
                  size="nav-row"
                >
                  <Link {...link} activeOptions={{ exact: true }}>
                    <Icon aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </Link>
                </Button>
              ))}
            </div>
          ))}
        </SettingsSearch>
      </nav>
    </aside>
  );
}

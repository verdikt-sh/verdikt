import type { UnsentItem } from "@repo/sdk";
import { ChevronsUpDown } from "lucide-react";
import {
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useState,
} from "react";

import { Button } from "~/components/ui/button";
import { WarningDot } from "~/components/ui/warning-dot";
import { UnreadDot } from "~/components/unread-dot";
import { loadedCode, useLoadedCode } from "~/lib/loaded-code";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

export type MenuOrganisation = {
  orgId: string;
  name: string;
  account?: string | null;
  unread: boolean;
  notSent: number;
  leaving: boolean;
};

export type MenuNotSent = {
  count: number;
  waiting: number;
  items: readonly UnsentItem[] | null;
  failed: boolean;
};

export type OrganisationMenuProps = {
  organisations: readonly MenuOrganisation[];
  current: string | null;
  personalUnread: boolean;
  personalAccount?: string | null | undefined;
  notSent: MenuNotSent;
  onSwitch: (space: string | null) => void;
  children: ReactNode;
};

const OPENING_KEYS: ReadonlySet<string> = new Set(["Enter", " ", "ArrowDown"]);

const ORGANISATION_DROPDOWN = loadedCode(
  () => import("~/features/sidebar/components/organisation-dropdown"),
  "organisation menu",
);

export function OrganisationMenu({ children, ...menu }: OrganisationMenuProps) {
  const loaded = useLoadedCode(ORGANISATION_DROPDOWN);
  const [asked, setAsked] = useState(false);
  const [focused, setFocused] = useState(false);
  const staying = menu.organisations.filter(({ leaving }) => !leaving);
  const elsewhere = {
    unread: menu.personalUnread || staying.some(({ unread }) => unread),
    notSent: staying.some(({ notSent }) => notSent > 0),
  };
  if (loaded !== null) {
    return (
      <loaded.OrganisationDropdown
        {...menu}
        startsOpen={asked}
        startsFocused={focused}
        trigger={<MenuTrigger elsewhere={elsewhere}>{children}</MenuTrigger>}
      />
    );
  }
  function askWithPointer(event: PointerEvent): void {
    if (event.button !== 0 || event.ctrlKey) return;
    event.preventDefault();
    setAsked((before) => !before);
  }
  function askWithKey(event: KeyboardEvent): void {
    if (!OPENING_KEYS.has(event.key)) return;
    event.preventDefault();
    setAsked(true);
  }
  return (
    <MenuTrigger
      elsewhere={elsewhere}
      aria-haspopup="menu"
      aria-expanded={false}
      onPointerDown={askWithPointer}
      onKeyDown={askWithKey}
      onFocus={() => {
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
      }}
    >
      {children}
    </MenuTrigger>
  );
}

function MenuTrigger({
  elsewhere,
  children,
  ...props
}: ComponentProps<typeof Button> & {
  elsewhere: { unread: boolean; notSent: boolean };
}) {
  return (
    <Button
      variant="sidebar-nav"
      size="nav-row"
      className="min-w-0 flex-1 shrink"
      {...props}
    >
      {children}
      <ChevronsUpDown
        aria-hidden="true"
        className="hidden size-3 @[15rem]:block"
      />
      {elsewhere.notSent && <WarningDot label={UNSENT_TEXTS.elsewhere} />}
      {elsewhere.unread && (
        <UnreadDot aria-label="Unread activity in another space" />
      )}
    </Button>
  );
}

import {
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useState,
} from "react";

import { Button } from "~/components/ui/button";
import { UnreadDot } from "~/components/unread-dot";
import { loadedCode, useLoadedCode } from "~/lib/loaded-code";

export type MenuOrganisation = {
  orgId: string;
  name: string;
  unread: boolean;
  leaving: boolean;
};

export type OrganisationMenuProps = {
  organisations: readonly MenuOrganisation[];
  current: string | null;
  personalUnread: boolean;
  insightsOf: string | null;
  storageAlert: boolean;
  onExport: (() => void) | null;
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
  const elsewhere =
    menu.personalUnread ||
    menu.organisations.some(({ unread, leaving }) => unread && !leaving);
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
}: ComponentProps<typeof Button> & { elsewhere: boolean }) {
  return (
    <Button
      variant="sidebar-nav"
      size="nav-row"
      className="-ml-1 min-w-0 flex-1"
      {...props}
    >
      {children}
      {elsewhere && <UnreadDot aria-label="Unread activity in another space" />}
    </Button>
  );
}

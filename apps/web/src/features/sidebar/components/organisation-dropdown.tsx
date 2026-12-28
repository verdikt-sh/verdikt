import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";

import { OrganisationTile } from "~/components/organisation-tile";
import { PersonalTile } from "~/components/personal-tile";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { UnreadDot } from "~/components/unread-dot";
import { NotSentSection } from "~/features/sidebar/components/not-sent-section";
import type { OrganisationMenuProps } from "~/features/sidebar/components/organisation-menu";

const PERSONAL = "personal";

type OrganisationDropdownProps = Omit<OrganisationMenuProps, "children"> & {
  trigger: ReactNode;
  startsOpen: boolean;
  startsFocused: boolean;
};

type SpaceItemProps = {
  value: string;
  name: string;
  account: string | null | undefined;
  tile: ReactNode;
  unread: boolean;
  leaving?: boolean;
};

export function OrganisationDropdown({
  organisations,
  current,
  personalUnread,
  personalAccount,
  notSent,
  onSwitch,
  trigger,
  startsOpen,
  startsFocused,
}: OrganisationDropdownProps) {
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (startsFocused) button.current?.focus();
  }, [startsFocused]);

  return (
    <DropdownMenu modal={false} defaultOpen={startsOpen}>
      <DropdownMenuTrigger ref={button} asChild>
        {trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        sideOffset={8}
        className="w-60"
        size="compact"
      >
        {notSent.count > 0 && <NotSentSection {...notSent} />}
        <DropdownMenuRadioGroup
          aria-label="Space"
          value={current ?? PERSONAL}
          onValueChange={(value) => {
            onSwitch(value === PERSONAL ? null : value);
          }}
        >
          <SpaceItem
            value={PERSONAL}
            name="Personal"
            account={personalAccount}
            tile={<PersonalTile />}
            unread={personalUnread}
          />
          {organisations.map(({ orgId, name, account, unread, leaving }) => (
            <SpaceItem
              key={orgId}
              value={orgId}
              name={name}
              account={account}
              tile={<OrganisationTile name={name} />}
              unread={unread}
              leaving={leaving}
            />
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild variant="space-action">
          <Link to="/settings/organization/connect">
            <span className="flex size-5 shrink-0 items-center justify-center">
              <Plus aria-hidden="true" className="size-3.5" />
            </span>
            Join another organization
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SpaceItem({
  value,
  name,
  account,
  tile,
  unread,
  leaving = false,
}: SpaceItemProps) {
  return (
    <DropdownMenuRadioItem variant="space" value={value} disabled={leaving}>
      {tile}
      <span className="min-w-0 flex-1">
        <span title={name} className="block truncate">
          {name}
        </span>
        {account && (
          <span title={account} className="block truncate text-note-muted">
            {account}
          </span>
        )}
      </span>
      {leaving && (
        <span className="shrink-0 text-muted-foreground">Leaving…</span>
      )}
      {unread && !leaving && (
        <UnreadDot
          aria-label="Unread activity"
          className="absolute right-[13px]"
        />
      )}
    </DropdownMenuRadioItem>
  );
}

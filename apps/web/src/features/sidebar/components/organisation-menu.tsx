import { Link } from "@tanstack/react-router";
import { ChartColumn, HardDrive } from "lucide-react";
import type { ReactNode } from "react";

import { OrganisationTile } from "~/components/organisation-tile";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { WarningDot } from "~/components/ui/warning-dot";
import { MESSAGES } from "~/lib/messages";

const PERSONAL = "personal";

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
  onSwitch: (space: string | null) => void;
  children: ReactNode;
};

export function OrganisationMenu({
  organisations,
  current,
  personalUnread,
  insightsOf,
  storageAlert,
  onSwitch,
  children,
}: OrganisationMenuProps) {
  const elsewhere =
    personalUnread ||
    organisations.some(({ unread, leaving }) => unread && !leaving);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="sidebar-nav"
          size="nav-row"
          className="-ml-1 min-w-0 flex-1"
        >
          {children}
          {elsewhere && <UnreadDot label="Unread activity in another space" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="w-60" size="compact">
        <DropdownMenuRadioGroup
          value={current ?? PERSONAL}
          onValueChange={(value) => {
            onSwitch(value === PERSONAL ? null : value);
          }}
        >
          <DropdownMenuRadioItem value={PERSONAL}>
            <HardDrive
              aria-hidden="true"
              className="size-3.5 text-muted-foreground"
            />
            <span className="min-w-0 flex-1 truncate">Personal</span>
            {personalUnread && <UnreadDot label="Unread activity" />}
          </DropdownMenuRadioItem>
          {organisations.map(({ orgId, name, unread, leaving }) => (
            <DropdownMenuRadioItem key={orgId} value={orgId} disabled={leaving}>
              <OrganisationTile name={name} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {leaving && (
                <span className="shrink-0 text-muted-foreground">Leaving…</span>
              )}
              {unread && !leaving && <UnreadDot label="Unread activity" />}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {insightsOf !== null && (
          <DropdownMenuItem asChild>
            <Link to="/insights">
              <ChartColumn
                aria-hidden="true"
                className="size-3.5 text-muted-foreground"
              />
              <span className="flex flex-1 items-center gap-2">
                Insights
                {storageAlert && (
                  <WarningDot
                    label={MESSAGES["STORAGE.RUNNING_OUT_MARK"].text}
                  />
                )}
              </span>
              <span className="min-w-0 truncate text-muted-foreground">
                {insightsOf}
              </span>
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link to="/settings/organization/connect">
            Join another organization
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/settings/organization">Organization settings</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UnreadDot({ label }: { label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="size-1.5 shrink-0 rounded-full bg-brand"
    />
  );
}

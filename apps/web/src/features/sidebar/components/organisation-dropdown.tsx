import { Link } from "@tanstack/react-router";
import { ChartColumn, HardDrive } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";

import { OrganisationTile } from "~/components/organisation-tile";
import { ShortcutHint } from "~/components/shortcut-hint";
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
import { UnreadDot } from "~/components/unread-dot";
import type { OrganisationMenuProps } from "~/features/sidebar/components/organisation-menu";
import { MESSAGES } from "~/lib/messages";

const PERSONAL = "personal";

type OrganisationDropdownProps = Omit<OrganisationMenuProps, "children"> & {
  trigger: ReactNode;
  startsOpen: boolean;
  startsFocused: boolean;
};

export function OrganisationDropdown({
  organisations,
  current,
  personalUnread,
  insightsOf,
  storageAlert,
  onExport,
  onSwitch,
  trigger,
  startsOpen,
  startsFocused,
}: OrganisationDropdownProps) {
  const button = useRef<HTMLButtonElement>(null);
  const shown = organisations.find(({ orgId }) => orgId === current);

  useLayoutEffect(() => {
    if (startsFocused) button.current?.focus();
  }, [startsFocused]);

  return (
    <DropdownMenu modal={false} defaultOpen={startsOpen}>
      <DropdownMenuTrigger ref={button} asChild>
        {trigger}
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
            {personalUnread && <UnreadDot aria-label="Unread activity" />}
          </DropdownMenuRadioItem>
          {organisations.map(({ orgId, name, unread, leaving }) => (
            <DropdownMenuRadioItem key={orgId} value={orgId} disabled={leaving}>
              <OrganisationTile name={name} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {leaving && (
                <span className="shrink-0 text-muted-foreground">Leaving…</span>
              )}
              {unread && !leaving && <UnreadDot aria-label="Unread activity" />}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/settings/general">
            <span className="flex-1">Settings</span>
            <ShortcutHint id="settings" />
          </Link>
        </DropdownMenuItem>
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
        {onExport !== null && (
          <DropdownMenuItem onSelect={onExport}>Export a copy</DropdownMenuItem>
        )}
        {shown !== undefined && (
          <DropdownMenuItem asChild>
            <Link to="/settings/organization">
              <span className="truncate">Manage {shown.name}</span>
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          {organisations.length === 0 ? (
            <Link to="/settings/organization">Join an organization</Link>
          ) : (
            <Link to="/settings/organization/connect">
              Join another organization
            </Link>
          )}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { Link } from "@tanstack/react-router";
import { Flag, Settings, TriangleAlert } from "lucide-react";
import type { FocusEvent } from "react";

import { OrganisationTile } from "~/components/organisation-tile";
import { PersonalTile } from "~/components/personal-tile";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { WarningDot } from "~/components/ui/warning-dot";
import { UploadingSpinner } from "~/components/uploading-spinner";
import {
  type MenuOrganisation,
  OrganisationMenu,
} from "~/features/sidebar/components/organisation-menu";
import { cn } from "~/lib/cn";
import { formatPercent } from "~/lib/format";
import { REPORT_BUTTON_ID } from "~/lib/problem-report-ask";
import { organisationLink, settingsPath } from "~/lib/settings-section";
import { SYNC_STATUS_LABELS } from "~/lib/sync-status-labels";
import { formatChangesNotSent, formatNotSent } from "~/lib/unsent-item";

export type SidebarFooterStatus =
  | { state: "uploading"; percent: number }
  | { state: "not-sent"; count: number; syncing: boolean }
  | { state: "syncing" | "synced" | "live-off" | "offline" | "paused" };

type SidebarFooterProps = { onReport: (anchor: DOMRect) => void } & (
  | { mode: "solo"; exporting: boolean }
  | {
      mode: "connected";
      organisations: readonly MenuOrganisation[];
      personalUnread: boolean;
      personalAccount?: string | null | undefined;
      shown: ShownOrganisation | null;
      onSwitch: (space: string | null) => void;
    }
);

type ShownOrganisation = {
  orgId: string;
  name: string;
  server: string;
  status: SidebarFooterStatus | null;
};

const ROOMY_TEXT = "sr-only @[15rem]:not-sr-only";

const WIDE_TEXT = "sr-only @xs:not-sr-only";

const ONLY_COPY = "The only copy of your work is on this device";

export function SidebarFooter(props: SidebarFooterProps) {
  return (
    <footer className="@container flex h-11 shrink-0 items-center border-t border-sidebar-border px-2">
      {props.mode === "solo" ? (
        <PersonalLink exporting={props.exporting} />
      ) : (
        <>
          <OrganisationMenu
            organisations={props.organisations}
            current={props.shown?.orgId ?? null}
            personalUnread={props.personalUnread}
            personalAccount={props.personalAccount}
            onSwitch={props.onSwitch}
          >
            {props.shown === null ? (
              <PersonalTile />
            ) : (
              <OrganisationTile name={props.shown.name} />
            )}
            <SpaceName>{props.shown?.name ?? "Personal"}</SpaceName>
          </OrganisationMenu>
          {props.shown !== null && props.shown.status !== null && (
            <SyncNote
              orgId={props.shown.orgId}
              status={props.shown.status}
              server={props.shown.server}
            />
          )}
        </>
      )}
      <ReportButton onReport={props.onReport} />
      <SettingsButton />
    </footer>
  );
}

function PersonalLink({ exporting }: { exporting: boolean }) {
  const status = exporting ? "Exporting…" : "Local only";
  return (
    <Button
      asChild
      variant="sidebar-nav"
      size="nav-row"
      className="min-w-0 flex-1 shrink"
    >
      <Link
        to={settingsPath("organizations")}
        title={`${status} · ${ONLY_COPY}`}
      >
        <PersonalTile />
        <SpaceName>Personal</SpaceName>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-label font-normal text-muted-foreground">
          {exporting && <UploadingSpinner className="size-3" />}
          <span className={ROOMY_TEXT}>{status}</span>
        </span>
      </Link>
    </Button>
  );
}

function SpaceName({ children }: { children: string }) {
  return (
    <span className="min-w-0 truncate text-row font-medium">{children}</span>
  );
}

function SettingsButton() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          asChild
          variant="ghost-muted"
          size="icon-sm"
          className="shrink-0"
        >
          <Link to="/settings/general" aria-label="Settings">
            <Settings aria-hidden="true" />
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <span>Settings</span>
        <ShortcutHint id="settings" />
      </TooltipContent>
    </Tooltip>
  );
}

function ReportButton({ onReport }: Pick<SidebarFooterProps, "onReport">) {
  return (
    <Tooltip>
      <TooltipTrigger asChild onFocus={keepTooltipClosed}>
        <Button
          id={REPORT_BUTTON_ID}
          variant="ghost-muted"
          size="icon-sm"
          className="shrink-0"
          aria-label="Report a problem"
          onClick={(event) => {
            onReport(event.currentTarget.getBoundingClientRect());
          }}
        >
          <Flag aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Report a problem</TooltipContent>
    </Tooltip>
  );
}

function keepTooltipClosed(event: FocusEvent): void {
  if (event.relatedTarget === null) {
    event.preventDefault();
  }
}

function SyncNote({
  orgId,
  status,
  server,
}: {
  orgId: string;
  status: SidebarFooterStatus;
  server: string;
}) {
  if (status.state === "not-sent") {
    return <NotSentNote {...status} server={server} />;
  }
  const label = SYNC_STATUS_LABELS[status.state];
  if (status.state === "synced" || status.state === "syncing") {
    return (
      <span
        data-sync={status.state}
        title={`${label} · ${server}`}
        className="sr-only"
      >
        {label}
      </span>
    );
  }
  const percent =
    status.state === "uploading" ? formatPercent(status.percent / 100) : null;
  return (
    <Button asChild variant="ghost-muted" size="note" className="shrink-0">
      <Link
        {...organisationLink(orgId)}
        data-sync={status.state}
        title={`${percent === null ? label : `${label} ${percent}`} · ${server}`}
      >
        {percent === null ? (
          <SyncTrouble label={label} paused={status.state === "paused"} />
        ) : (
          <>
            <UploadingSpinner className="hidden size-3 @[15rem]:block" />
            <span className="tabular-nums">
              <span className={WIDE_TEXT}>{label} </span>
              {percent}
            </span>
          </>
        )}
      </Link>
    </Button>
  );
}

function NotSentNote({
  count,
  syncing,
  server,
}: {
  count: number;
  syncing: boolean;
  server: string;
}) {
  return (
    <Button asChild variant="ghost-muted" size="note" className="shrink-0">
      <Link
        to="/settings/organization/not-sent"
        data-sync="not-sent"
        title={`${formatChangesNotSent(count)} · ${server}`}
      >
        <span className="flex size-3 items-center justify-center">
          {syncing ? <UploadingSpinner className="size-3" /> : <WarningDot />}
        </span>
        <span className="tabular-nums">{formatNotSent(count)}</span>
      </Link>
    </Button>
  );
}

function SyncTrouble({ label, paused }: { label: string; paused: boolean }) {
  return (
    <>
      <TriangleAlert
        aria-hidden="true"
        className={cn(
          "size-3 text-warning",
          paused ? "@xs:hidden" : "@[15rem]:hidden",
        )}
      />
      <span className={cn("text-warning", paused ? WIDE_TEXT : ROOMY_TEXT)}>
        {label}
      </span>
    </>
  );
}

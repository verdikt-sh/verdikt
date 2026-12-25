import { Link } from "@tanstack/react-router";
import { Flag, HardDrive, Settings } from "lucide-react";
import type { FocusEvent } from "react";

import { OrganisationTile } from "~/components/organisation-tile";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { UploadingSpinner } from "~/components/uploading-spinner";
import {
  type MenuOrganisation,
  OrganisationMenu,
} from "~/features/sidebar/components/organisation-menu";
import { cn } from "~/lib/cn";
import { formatPercent } from "~/lib/format";
import { REPORT_BUTTON_ID } from "~/lib/problem-report-ask";
import { SYNC_STATUS_LABELS } from "~/lib/sync-status-labels";

export type SidebarFooterStatus =
  | { state: "uploading"; percent: number }
  | { state: "syncing" | "synced" | "offline" | "paused" };

type SidebarFooterProps = { onReport: (anchor: DOMRect) => void } & (
  | { mode: "solo"; exporting: boolean; onExport: () => void }
  | {
      mode: "connected";
      organisations: readonly MenuOrganisation[];
      personalUnread: boolean;
      shown: ShownOrganisation | null;
      onSwitch: (space: string | null) => void;
    }
);

type ShownOrganisation = {
  orgId: string;
  name: string;
  server: string;
  readsInsights: boolean;
  storageAlert: boolean;
  status: SidebarFooterStatus | null;
};

const FOOTER_CLASS =
  "@container flex h-11 shrink-0 items-center gap-1 border-t border-sidebar-border pr-1.5 pl-3";

const STATUS_CLASS =
  "flex h-full shrink-0 items-center gap-1.5 text-label font-normal text-muted-foreground";

const ROOMY_TEXT = "sr-only @[15rem]:not-sr-only";

const WIDE_TEXT = "sr-only @xs:not-sr-only";

const STATUS_TEXT = {
  syncing: "sr-only",
  synced: "sr-only",
  offline: ROOMY_TEXT,
  paused: WIDE_TEXT,
} as const;

const ONLY_COPY = "The only copy of your work is on this device";

export function SidebarFooter(props: SidebarFooterProps) {
  if (props.mode === "solo") {
    const soloStatus = props.exporting ? "Exporting…" : "Local only";
    return (
      <footer className={FOOTER_CLASS}>
        <OrganisationMenu
          organisations={[]}
          current={null}
          personalUnread={false}
          insightsOf={null}
          storageAlert={false}
          onExport={props.exporting ? null : props.onExport}
          onSwitch={staysInPersonal}
        >
          <span
            title={`${soloStatus} · ${ONLY_COPY}`}
            className="flex min-w-0 flex-1 items-center gap-2"
          >
            <PersonalName />
            <span className={STATUS_CLASS}>
              {props.exporting && <UploadingSpinner className="size-3" />}
              <span className={ROOMY_TEXT}>{soloStatus}</span>
            </span>
          </span>
        </OrganisationMenu>
        <ReportButton onReport={props.onReport} />
        <SettingsButton />
      </footer>
    );
  }
  const { organisations, personalUnread, shown, onSwitch } = props;
  return (
    <footer className={FOOTER_CLASS}>
      <OrganisationMenu
        organisations={organisations}
        current={shown?.orgId ?? null}
        personalUnread={personalUnread}
        insightsOf={shown?.readsInsights === true ? shown.name : null}
        storageAlert={shown?.storageAlert === true}
        onExport={null}
        onSwitch={onSwitch}
      >
        {shown === null ? (
          <PersonalName />
        ) : (
          <>
            <OrganisationTile name={shown.name} />
            <span className="min-w-0 flex-1 truncate text-row font-medium">
              {shown.name}
            </span>
            {shown.status !== null && (
              <span
                data-sync={shown.status.state}
                title={`${statusText(shown.status)} · ${shown.server}`}
                className={STATUS_CLASS}
              >
                <SyncStatusNote status={shown.status} />
              </span>
            )}
          </>
        )}
      </OrganisationMenu>
      <ReportButton onReport={props.onReport} />
      <SettingsButton />
    </footer>
  );
}

function staysInPersonal(): void {
  return undefined;
}

function PersonalName() {
  return (
    <>
      <HardDrive
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="min-w-0 flex-1 truncate text-row font-medium">
        Personal
      </span>
    </>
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
          className="-ml-1 shrink-0"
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

function statusText(status: SidebarFooterStatus): string {
  const label = SYNC_STATUS_LABELS[status.state];
  return status.state === "uploading"
    ? `${label} ${formatPercent(status.percent / 100)}`
    : label;
}

function SyncStatusNote({ status }: { status: SidebarFooterStatus }) {
  if (status.state === "uploading") {
    return (
      <>
        <UploadingSpinner className="hidden size-3 @[15rem]:block" />
        <span className="tabular-nums">
          <span className={WIDE_TEXT}>{SYNC_STATUS_LABELS.uploading} </span>
          {formatPercent(status.percent / 100)}
        </span>
      </>
    );
  }
  return (
    <>
      <span
        aria-hidden="true"
        className="flex size-3 items-center justify-center"
      >
        {status.state === "syncing" ? (
          <UploadingSpinner className="size-3" />
        ) : (
          <span
            className={cn(
              "size-1.5 rounded-full bg-current",
              status.state === "synced" ? "text-success" : "text-warning",
            )}
          />
        )}
      </span>
      <span className={STATUS_TEXT[status.state]}>
        {SYNC_STATUS_LABELS[status.state]}
      </span>
    </>
  );
}

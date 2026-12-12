import { Flag, HardDrive } from "lucide-react";
import type { FocusEvent, ReactNode } from "react";

import { OrganisationTile } from "~/components/organisation-tile";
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
  | { mode: "solo"; action?: ReactNode }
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
  "flex h-11 shrink-0 items-center gap-1 border-t border-sidebar-border pr-1.5 pl-3";

export function SidebarFooter(props: SidebarFooterProps) {
  if (props.mode === "solo") {
    return (
      <footer className={FOOTER_CLASS}>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <HardDrive
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground"
          />
          <span className="truncate text-note-muted">Only copy is local</span>
          {props.action}
        </div>
        <ReportButton onReport={props.onReport} />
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
        onSwitch={onSwitch}
      >
        {shown === null ? (
          <>
            <HardDrive
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 flex-1 truncate text-row font-medium">
              Personal
            </span>
          </>
        ) : (
          <>
            <OrganisationTile name={shown.name} />
            <span className="min-w-0 flex-1 truncate text-row font-medium">
              {shown.name}
            </span>
            {shown.status !== null && (
              <span
                data-sync={shown.status.state}
                title={`Connected to ${shown.server}`}
                className="flex shrink-0 items-center gap-1.5 text-label font-normal text-muted-foreground"
              >
                <SyncStatusNote status={shown.status} />
              </span>
            )}
          </>
        )}
      </OrganisationMenu>
      <ReportButton onReport={props.onReport} />
    </footer>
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

function SyncStatusNote({ status }: { status: SidebarFooterStatus }) {
  if (status.state === "uploading") {
    return (
      <>
        <UploadingSpinner className="size-3" />
        <span className="tabular-nums">
          {SYNC_STATUS_LABELS.uploading} {formatPercent(status.percent / 100)}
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
      {status.state === "syncing" || status.state === "synced" ? (
        <span
          data-widest={SYNC_STATUS_LABELS.syncing}
          className="inline-grid after:invisible after:[grid-area:1/1] after:content-[attr(data-widest)]"
        >
          <span className="[grid-area:1/1]">
            {SYNC_STATUS_LABELS[status.state]}
          </span>
        </span>
      ) : (
        SYNC_STATUS_LABELS[status.state]
      )}
    </>
  );
}

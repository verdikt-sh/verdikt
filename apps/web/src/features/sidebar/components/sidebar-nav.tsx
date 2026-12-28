import type { ShortcutId } from "@repo/sdk/electron-bridge";
import { Link } from "@tanstack/react-router";
import {
  Archive,
  CalendarClock,
  ChartColumn,
  CloudOff,
  LayoutGrid,
  SquarePen,
  TriangleAlert,
  Workflow,
} from "lucide-react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { InsightsEntry } from "~/features/sidebar/hooks/use-insights-entry";
import { MESSAGES } from "~/lib/messages";
import { formatCount } from "~/lib/number-format";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type SidebarNavProps = {
  newTaskDisabledReason: string | null;
  showBoard: boolean;
  insights: InsightsEntry;
  automationsToLookAt: number;
  notSent: number | null;
  automationShown?: boolean;
  ofArchivedRun?: boolean;
};

type NavRowProps = {
  icon: React.ReactNode;
  label: string;
  disabledReason: string | null;
  to?:
    | "/new-task"
    | "/board"
    | "/archived"
    | "/flows"
    | "/automations"
    | "/insights"
    | "/not-sent";
  exact?: boolean;
  shortcut?: ShortcutId;
  warning?: string | null;
  count?: number;
};

function NavRow({
  icon,
  label,
  disabledReason,
  to,
  shortcut,
  exact = true,
  warning = null,
  count = 0,
}: NavRowProps) {
  const content = (
    <>
      {icon}
      <span className="flex-1">{label}</span>
      {warning !== null && (
        <TriangleAlert
          role="img"
          aria-label={warning}
          className="size-3.5 text-warning!"
        />
      )}
      {count > 0 && (
        <>
          {" "}
          <span className="shrink-0 text-label text-muted-foreground tabular-nums">
            {formatCount(count)} <span className="sr-only">to look at</span>
          </span>
        </>
      )}
    </>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {to === undefined || disabledReason !== null ? (
          <Button
            variant="sidebar-entry"
            size="nav-row"
            aria-disabled={disabledReason === null ? undefined : true}
          >
            {content}
          </Button>
        ) : (
          <Button asChild variant="sidebar-entry" size="nav-row">
            <Link to={to} activeOptions={{ exact }}>
              {content}
            </Link>
          </Button>
        )}
      </TooltipTrigger>
      <TooltipContent side="right">
        {disabledReason ?? (
          <>
            <span>{warning ?? label}</span>
            {shortcut !== undefined && <ShortcutHint id={shortcut} />}
          </>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

export function SidebarNav({
  newTaskDisabledReason,
  showBoard,
  insights,
  automationsToLookAt,
  notSent,
  automationShown = false,
  ofArchivedRun = false,
}: SidebarNavProps) {
  return (
    <nav aria-label="Main" className="flex shrink-0 flex-col gap-px px-2 pb-1">
      <NavRow
        icon={<SquarePen aria-hidden="true" />}
        label="New task"
        disabledReason={newTaskDisabledReason}
        to="/new-task"
        shortcut="new-task"
      />
      {showBoard && (
        <NavRow
          icon={<LayoutGrid aria-hidden="true" />}
          label="Board"
          disabledReason={null}
          to="/board"
        />
      )}
      <NavRow
        icon={<Archive aria-hidden="true" />}
        label="Archived"
        disabledReason={null}
        to="/archived"
        exact={automationShown && ofArchivedRun}
      />
      <NavRow
        icon={<Workflow aria-hidden="true" />}
        label="Flows"
        disabledReason={null}
        to="/flows"
        exact={false}
      />
      <NavRow
        icon={<CalendarClock aria-hidden="true" />}
        label="Automations"
        disabledReason={null}
        to="/automations"
        exact={automationShown}
        count={automationsToLookAt}
      />
      <NavRow
        icon={<ChartColumn aria-hidden="true" />}
        label="Insights"
        disabledReason={null}
        to="/insights"
        exact={false}
        warning={
          insights.runningOut ? MESSAGES["STORAGE.RUNNING_OUT_MARK"].text : null
        }
      />
      {notSent !== null && (
        <NavRow
          icon={
            <CloudOff
              aria-hidden="true"
              className={notSent > 0 ? "text-warning!" : undefined}
            />
          }
          label={UNSENT_TEXTS.mark}
          disabledReason={null}
          to="/not-sent"
          count={notSent}
        />
      )}
    </nav>
  );
}

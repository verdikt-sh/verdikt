import type { Automation } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { CalendarClock, Plus } from "lucide-react";
import { useState } from "react";

import { useAutomations } from "~/api/automation.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle, Page } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { buttonVariants } from "~/components/ui/button";
import { Empty } from "~/components/ui/empty";
import { VirtualList } from "~/components/virtual-list";
import {
  AUTOMATION_COLUMNS,
  AutomationRow,
} from "~/features/automations/components/automation-row";
import { BackBanner } from "~/features/automations/components/elsewhere-banner";
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { cn } from "~/lib/cn";

const ROW_HEIGHT = 52;

const HEADINGS = ["Starts", "Last run", "Next"] as const;

function keyOf({ id }: Automation): string {
  return id;
}

function heightOf(): number {
  return ROW_HEIGHT;
}

function NoAutomations() {
  return (
    <Page>
      <div className="mt-37">
        <Empty
          icon={<CalendarClock aria-hidden="true" className="size-4" />}
          title="No automations yet"
          action={
            <Link
              to="/automations/new"
              className={buttonVariants({ size: "sm" })}
            >
              New automation
            </Link>
          }
        >
          Run a flow on a schedule, or each time a tool finds something, while
          Verdikt is open.
        </Empty>
      </div>
    </Page>
  );
}

function AutomationTable({
  automations,
  scrollParent,
}: {
  automations: readonly Automation[];
  scrollParent: HTMLElement | null;
}) {
  return (
    <div className="@container px-5 pt-4 pb-16">
      <div
        aria-hidden="true"
        className={cn(AUTOMATION_COLUMNS, "border-b pb-2 text-note-muted")}
      >
        <span>Name</span>
        {HEADINGS.map((heading) => (
          <span key={heading} className="hidden @3xl:block">
            {heading}
          </span>
        ))}
      </div>
      <VirtualList
        role="list"
        aria-label="Automations"
        rows={automations}
        rowKey={keyOf}
        rowHeight={heightOf}
        keepMounted={[]}
        keepVisible={null}
        measured
        scrollParent={scrollParent}
        renderRow={(automation) => <AutomationRow automation={automation} />}
      />
    </div>
  );
}

export function AutomationsListContainer() {
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  const space = useShownSpace();
  const { automations, failed, reread } = useAutomations(space.current);
  return (
    <main
      ref={setScroll}
      aria-label="Automations"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">Automations</HeaderTitle>
      </HeaderPortal>
      {automations !== null && automations.length > 0 && (
        <HeaderPortal slot="actions">
          <Link
            to="/automations/new"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            <Plus aria-hidden="true" data-icon="inline-start" />
            New automation
          </Link>
        </HeaderPortal>
      )}
      {automations === null ? (
        failed ? (
          <NotLoaded code="AUTOMATIONS.NOT_LOADED" onRetry={reread} />
        ) : (
          <LoadingIndicator />
        )
      ) : automations.length === 0 ? (
        <NoAutomations />
      ) : (
        <>
          <BackBanner automations={automations} />
          <AutomationTable automations={automations} scrollParent={scroll} />
        </>
      )}
    </main>
  );
}

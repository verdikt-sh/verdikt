import type { Automation } from "@repo/sdk";
import { Link, useParams } from "@tanstack/react-router";
import { Plus, TriangleAlert } from "lucide-react";

import { useAutomations } from "~/api/automation.queries";
import { useFlow } from "~/api/flow.queries";
import { PageSection } from "~/components/app-shell/page";
import { OccurrenceMark } from "~/components/occurrence-mark";
import { buttonVariants } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { flowFaultOf } from "~/features/automations/lib/flow-fault";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useNow } from "~/hooks/use-now";
import { isSaved } from "~/lib/automation-cache";
import { pauseNeed, shownPauseOf } from "~/lib/automation-state";
import { cn } from "~/lib/cn";
import { lastRunText, occurrenceMark } from "~/lib/occurrence-words";
import { scheduleWords } from "~/lib/schedule";

const NONE: readonly Automation[] = [];

function State({ automation }: { automation: Automation }) {
  const now = useNow();
  const { enabled, lastRun } = automation;
  const pause = shownPauseOf(automation);
  if (pause !== null) {
    const need = pauseNeed({ ...automation, pause });
    return (
      <span className="flex size-3.5" title={need}>
        <TriangleAlert aria-hidden="true" className="size-3.5 text-warning" />
        <span className="sr-only">Paused: {need}</span>
      </span>
    );
  }
  if (!enabled) {
    return <span className="text-note-muted">Off</span>;
  }
  return lastRun === null ? null : (
    <OccurrenceMark
      mark={occurrenceMark(lastRun)}
      label={lastRunText(lastRun, now)}
    />
  );
}

function AutomationLine({ automation }: { automation: Automation }) {
  const content = (
    <>
      <span className="min-w-0 flex-1 truncate">{automation.name}</span>
      <span className="shrink-0 text-note-muted">
        {scheduleWords(automation.cron)}
      </span>
      <span className="flex min-w-3.5 shrink-0 justify-end">
        <State automation={automation} />
      </span>
    </>
  );
  const className = "flex h-10 items-center gap-3 px-3 text-item";
  return (
    <li>
      {isSaved(automation) ? (
        <Link
          to="/automations/$automationId"
          params={{ automationId: automation.id }}
          className={`${className} outline-none hover:bg-accent/50 focus-visible:bg-accent/50`}
        >
          {content}
        </Link>
      ) : (
        <span className={className}>{content}</span>
      )}
    </li>
  );
}

export function FlowAutomationsContainer() {
  const flowId = useParams({
    from: "/_app/flows/$flowId",
    select: (params) => params.flowId,
  });
  const { flow } = useFlow(flowId);
  const space = useShownSpace().current;
  const { automations, failed, reread } = useAutomations(space);
  const shown = (automations ?? NONE).filter(
    (automation) => automation.flow.id === flowId,
  );
  const schedulable = flow !== null && flowFaultOf(flow) === null;
  if (
    !failed &&
    (automations === null || (shown.length === 0 && !schedulable))
  ) {
    return null;
  }
  return (
    <PageSection
      title="Automations"
      description="Run it on a schedule"
      action={
        schedulable && (
          <Link
            to="/automations/new"
            search={{ flow: flowId }}
            className={cn(buttonVariants({ variant: "outline", size: "xs" }))}
          >
            <Plus aria-hidden="true" data-icon="inline-start" />
            Schedule
          </Link>
        )
      }
    >
      {automations === null && (
        <NotLoaded code="AUTOMATIONS.NOT_LOADED" onRetry={reread} />
      )}
      {shown.length > 0 && (
        <Card edge="border" size="list">
          <ul aria-label="Automations" className="divide-y">
            {shown.map((automation) => (
              <AutomationLine key={automation.id} automation={automation} />
            ))}
          </ul>
        </Card>
      )}
    </PageSection>
  );
}

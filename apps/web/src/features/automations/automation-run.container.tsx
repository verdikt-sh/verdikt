import type { AutomationDetail, OccurrenceDetail } from "@repo/sdk";
import {
  automationRunTitle,
  automationStampOf,
} from "@repo/sdk/automation-title";
import { Link, Navigate, useNavigate, useParams } from "@tanstack/react-router";
import { CalendarClock, Clock, FolderGit2 } from "lucide-react";

import { useAutomation, useAutomationRun } from "~/api/automation.queries";
import { useTaskList, useTaskListRereadWhile } from "~/api/task.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { useOtherSpacePage } from "~/components/app-shell/other-space-page";
import { Page, PageHeader } from "~/components/app-shell/page";
import { AutomationsBreadcrumb } from "~/components/automations-breadcrumb";
import { LoadingIndicator } from "~/components/loading-indicator";
import { OccurrenceMark } from "~/components/occurrence-mark";
import { Empty } from "~/components/ui/empty";
import { HeldRun } from "~/features/automations/components/held-run";
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { runDestination } from "~/features/automations/lib/run-destination";
import { useClose } from "~/hooks/use-close";
import { flowTokenOf } from "~/lib/automation-state";
import { MESSAGES } from "~/lib/messages";
import { occurrenceMark, occurrenceText } from "~/lib/occurrence-words";

type Run = NonNullable<OccurrenceDetail["occurrence"]>;

const FROM = "/_app/automations/$automationId_/runs/$occurrenceId";

function useTaskOf(run: Run | null): string | null {
  const taskId = run?.task?.place === "live" ? run.task.id : null;
  const tasks = useTaskList().data?.tasks;
  const listed = tasks?.some(({ id }) => id === taskId) ?? false;
  useTaskListRereadWhile(taskId !== null && !listed);
  return listed ? taskId : null;
}

function RunAbout({ run, repo }: { run: Run; repo: string | null }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-row-muted">
      <Link
        to="/automations/$automationId"
        params={{ automationId: run.automationId }}
        className="flex min-w-0 items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <Clock aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="truncate">
          From the {run.automationName} automation
        </span>
      </Link>
      {repo !== null && (
        <span className="flex items-center gap-1.5">
          <FolderGit2 aria-hidden="true" className="size-3.5" />
          <span className="sr-only">Repository </span>
          {repo}
        </span>
      )}
    </div>
  );
}

function RunState({
  found,
  run,
  detail,
}: {
  found: OccurrenceDetail;
  run: Run;
  detail: AutomationDetail | null;
}) {
  const navigate = useNavigate();
  const { status, id, automationId, hold } = run;
  if (status === "held" || status === "starting" || run.task !== null) {
    return (
      <HeldRun
        id={id}
        automationId={automationId}
        starting={status !== "held"}
        about={{
          hold,
          questions: found.questions,
          tools: found.tools,
          flowTrusts: found.flowTrusts,
          flow:
            detail === null ? "the flow" : flowTokenOf(detail.automation.flow),
          secretInputs: detail?.secretInputs.map(({ name }) => name) ?? [],
        }}
        onSkip={() => {
          void navigate({
            to: "/automations/$automationId",
            params: { automationId },
            replace: true,
          });
        }}
      />
    );
  }
  return (
    <p className="mt-7 flex items-start gap-2 text-row">
      <span className="mt-0.75">
        <OccurrenceMark mark={occurrenceMark(run)} />
      </span>
      {occurrenceText(run)}
    </p>
  );
}

function takenOver(run: Run, detail: AutomationDetail | null): string | null {
  if (run.status !== "skipped" || run.skipReason !== "replaced") {
    return null;
  }
  const held = detail?.automation.runs.find(({ status }) => status === "held");
  return held?.id ?? null;
}

function RunPage({ found, run }: { found: OccurrenceDetail; run: Run }) {
  const { detail, loading } = useAutomation(run.automationId);
  const at = new Date(run.namedAt);
  const taskId = useTaskOf(run);
  const destination = runDestination(run);
  const otherSpace = useOtherSpacePage("automation", detail?.automation);
  if (otherSpace !== null) {
    return otherSpace;
  }
  if (
    destination !== null &&
    (taskId !== null || run.task?.place === "archived")
  ) {
    return <Navigate {...destination} replace />;
  }
  const heldNow = takenOver(run, detail);
  if (heldNow !== null) {
    return (
      <Navigate
        to="/automations/$automationId/runs/$occurrenceId"
        params={{ automationId: run.automationId, occurrenceId: heldNow }}
        replace
      />
    );
  }
  return (
    <>
      <HeaderPortal slot="title">
        <AutomationsBreadcrumb
          automation={{ id: run.automationId, name: run.automationName }}
          here={automationStampOf(at)}
        />
      </HeaderPortal>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Page width="wide">
          <PageHeader
            scale="view"
            title={automationRunTitle(run.automationName, at)}
          />
          <RunAbout run={run} repo={detail?.automation.repo.name ?? null} />
          {loading && run.hold?.reason === "secret" ? (
            <LoadingIndicator />
          ) : (
            <RunState found={found} run={run} detail={detail} />
          )}
        </Page>
      </div>
    </>
  );
}

export function AutomationRunContainer() {
  const { automationId, occurrenceId } = useParams({ from: FROM });
  const { run: found, failed, reread } = useAutomationRun(occurrenceId);
  const navigate = useNavigate();
  useClose(() => {
    void navigate({
      to: "/automations/$automationId",
      params: { automationId },
    });
  });
  const run = found?.occurrence ?? null;
  return (
    <main
      aria-label="Run"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      {found !== null && run !== null ? (
        <RunPage key={occurrenceId} found={found} run={run} />
      ) : found !== null ? (
        <div className="mt-30">
          <Empty
            frame="none"
            icon={<CalendarClock aria-hidden="true" className="size-4" />}
            title={MESSAGES["HELD.GONE"].text}
          >
            The history of its automation has the others.
          </Empty>
        </div>
      ) : failed ? (
        <NotLoaded code="HELD.NOT_LOADED" onRetry={reread} />
      ) : (
        <LoadingIndicator />
      )}
    </main>
  );
}

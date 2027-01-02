import type { Automation, Occurrence } from "@repo/sdk";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
} from "react";

import { useAutomationRuns } from "~/api/automation.queries";
import { PageSection } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { VirtualList } from "~/components/virtual-list";
import { HistoryRow } from "~/features/automations/components/history-row";
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { QueuedRuns } from "~/features/automations/components/queued-runs";
import { RUNS_PER_PAGE } from "~/lib/automation-queries";
import { formatCount } from "~/lib/format";
import { THIS_DEVICE } from "~/lib/secret-place";

type HistoryListProps = {
  automation: Automation;
  queued: readonly Occurrence[];
  scrollParent: HTMLElement | null;
};

const ROW_HEIGHT = 40;

const READ_AHEAD = "0px 0px 600px 0px";

function keyOf({ id }: Occurrence): string {
  return id;
}

function heightOf(): number {
  return ROW_HEIGHT;
}

function OlderRuns({
  scrollParent,
  onNear,
}: {
  scrollParent: HTMLElement | null;
  onNear: () => void;
}) {
  const mark = useRef<HTMLDivElement>(null);
  const near = useEffectEvent(onNear);
  useEffect(() => {
    const element = mark.current;
    if (element === null || scrollParent === null) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) {
          near();
        }
      },
      { root: scrollParent, rootMargin: READ_AHEAD },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [scrollParent]);
  return <div ref={mark} aria-hidden="true" className="h-px" />;
}

function Runs({
  heading,
  total,
  children,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  total: number;
  children: ReactNode;
}) {
  return (
    <div className="@container mt-7">
      <PageSection
        title="Runs"
        titleRole="heading"
        titleRef={heading}
        description={total > RUNS_PER_PAGE ? formatCount(total) : undefined}
      >
        <div className="pt-2">{children}</div>
      </PageSection>
    </div>
  );
}

function NoRuns({ automation }: { automation: Automation }) {
  const { runsHere, enabled, starts } = automation;
  return (
    <p className="border-t py-4 text-note-muted">
      No run on {THIS_DEVICE.device} yet.
      {!runsHere && " Earlier runs stay on your other computer."}
      {runsHere &&
        enabled &&
        starts.kind === "tool" &&
        ` What was already there starts nothing: the next thing ${starts.tool.name} finds does.`}
    </p>
  );
}

export function HistoryList({
  automation,
  queued: queue,
  scrollParent,
}: HistoryListProps) {
  const { id: automationId, starts, reading } = automation;
  const heading = useRef<HTMLHeadingElement>(null);
  const { runs, total, hasOlder, readingOlder, failed, readOlder, reread } =
    useAutomationRuns(automationId);
  if (runs === null) {
    return <LoadingIndicator />;
  }
  const byEvent =
    starts.kind === "tool" || runs.some(({ event }) => event !== null);
  const queued = queue.length > 0 && (
    <QueuedRuns
      automationId={automationId}
      queued={queue}
      total={reading?.queued ?? queue.length}
      scrollParent={scrollParent}
      onLastSkipped={() => {
        heading.current?.focus();
      }}
    />
  );
  if (runs.length === 0) {
    return (
      <>
        {queued}
        <Runs heading={heading} total={total}>
          {failed ? (
            <NotLoaded code="AUTOMATION.RUNS_NOT_LOADED" onRetry={reread} />
          ) : (
            <NoRuns automation={automation} />
          )}
        </Runs>
      </>
    );
  }
  return (
    <>
      {queued}
      <Runs heading={heading} total={total}>
        <VirtualList
          role="list"
          aria-label="Runs"
          className="border-t"
          rows={runs}
          rowKey={keyOf}
          rowHeight={heightOf}
          keepMounted={[]}
          keepVisible={null}
          measured
          scrollParent={scrollParent}
          renderRow={(run) => <HistoryRow occurrence={run} byEvent={byEvent} />}
        />
        {hasOlder && failed ? (
          <NotLoaded code="AUTOMATION.OLDER_NOT_LOADED" onRetry={readOlder} />
        ) : hasOlder ? (
          <OlderRuns
            key={`${runs.length} ${readingOlder}`}
            scrollParent={scrollParent}
            onNear={readOlder}
          />
        ) : (
          total > RUNS_PER_PAGE && (
            <p className="py-4 text-center text-note-muted">The first run</p>
          )
        )}
      </Runs>
    </>
  );
}

import type { Occurrence } from "@repo/sdk";

import { useSkipQueued } from "~/api/trigger.mutations";
import { PageSection } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { VirtualList } from "~/components/virtual-list";
import { EventCell } from "~/features/automations/components/event-cell";
import { runName } from "~/features/automations/lib/trigger-words";
import { formatCount } from "~/lib/format";
import { notifyFailure } from "~/lib/notify";

type QueuedRunsProps = {
  automationId: string;
  queued: readonly Occurrence[];
  total: number;
  scrollParent: HTMLElement | null;
};

const ROW_HEIGHT = 40;

function keyOf({ id }: Occurrence): string {
  return id;
}

function heightOf(): number {
  return ROW_HEIGHT;
}

function QueuedRow({
  run,
  position,
  onSkip,
}: {
  run: Occurrence;
  position: number;
  onSkip: () => void;
}) {
  return (
    <div
      role="listitem"
      className="flex min-h-10 items-center gap-3 border-b px-3 text-item"
    >
      <span className="min-w-3.5 text-right text-detail-muted tabular-nums">
        {formatCount(position)}
      </span>
      <EventCell run={run} />
      <Button
        variant="ghost-muted"
        size="xs"
        aria-label={`Skip ${runName(run)}`}
        onClick={onSkip}
      >
        Skip
      </Button>
    </div>
  );
}

export function QueuedRuns({
  automationId,
  queued,
  total,
  scrollParent,
}: QueuedRunsProps) {
  const skip = useSkipQueued(automationId);
  const positions = new Map(queued.map(({ id }, index) => [id, index + 1]));
  const more = total - queued.length;
  return (
    <div className="@container mt-7">
      <PageSection
        title="Queued"
        titleRole="heading"
        description={`${formatCount(Math.max(total, queued.length))}, one at a time, 20 an hour at most`}
      >
        <div className="pt-2">
          <VirtualList
            role="list"
            aria-label="Queued"
            className="border-t"
            rows={queued}
            rowKey={keyOf}
            rowHeight={heightOf}
            keepMounted={[]}
            keepVisible={null}
            measured
            scrollParent={scrollParent}
            renderRow={(run) => (
              <QueuedRow
                run={run}
                position={positions.get(run.id) ?? 0}
                onSkip={() => {
                  skip.mutateAsync({ id: run.id }).catch((error: unknown) => {
                    notifyFailure(error, "HELD.NOT_SKIPPED");
                  });
                }}
              />
            )}
          />
          {more > 0 && (
            <p className="px-3 py-2 text-note-muted">
              and {formatCount(more)} more
            </p>
          )}
        </div>
      </PageSection>
    </div>
  );
}

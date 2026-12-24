import type { FlowSummary } from "@repo/sdk";
import type { ReactNode } from "react";

import { FlowVersionBadge } from "~/components/flow-version-badge";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { stepCountOf } from "~/lib/flow-node";
import type { FlowView } from "~/lib/flow-view-storage";

const VIEWS = [
  { view: "list", label: "List" },
  { view: "graph", label: "Graph" },
] as const satisfies readonly { view: FlowView; label: string }[];

export type ShownView = { view: FlowView; onView: (view: FlowView) => void };

export function PaneHeader({
  description,
  extra,
  children,
}: {
  description: string | null;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-19.5 shrink-0 flex-col justify-center gap-1.5 border-b px-4 py-2.5">
      <div className="flex h-7 min-w-0 items-center gap-2">{children}</div>
      <p
        title={description ?? undefined}
        className="h-5 truncate text-note-muted"
      >
        {description}
      </p>
      {extra}
    </div>
  );
}

export function FlowPaneHeader({
  flow,
  shown: { view, onView },
  runFrom,
}: {
  flow: Pick<
    FlowSummary,
    "token" | "description" | "stepCount" | "local" | "deletedLocally"
  >;
  shown: ShownView;
  runFrom: ReactNode;
}) {
  return (
    <PaneHeader description={flow.description} extra={runFrom}>
      <p title={flow.token} className="min-w-0 truncate text-section-title">
        <span className="font-mono">{flow.token}</span>
      </p>
      <span className="shrink-0 text-note-muted">
        {stepCountOf(flow.stepCount)}
      </span>
      <span className="hidden shrink-0 @2xl/launch:inline-flex">
        <FlowVersionBadge flow={flow} />
      </span>
      <SegmentedControl
        size="label"
        aria-label="Show the steps as"
        className="ml-auto shrink-0"
      >
        {VIEWS.map((one) => (
          <SegmentedControlItem
            key={one.view}
            type="button"
            size="label"
            aria-current={view === one.view ? "page" : undefined}
            onClick={() => {
              onView(one.view);
            }}
          >
            {one.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </PaneHeader>
  );
}

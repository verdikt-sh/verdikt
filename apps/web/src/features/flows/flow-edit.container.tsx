import type { FlowChanges, FlowDetail } from "@repo/sdk";
import { Link, useParams } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { useFlow, useFlowChanges } from "~/api/flow.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageHeader } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Badge } from "~/components/ui/badge";
import { buttonVariants } from "~/components/ui/button";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { ChangeFlowCard } from "~/features/flows/components/change-flow";
import {
  type ComparedSide,
  ComparisonGraph,
  FlowChangesState,
  OpenSessionLink,
} from "~/features/flows/components/flow-changes";
import { FlowProblem } from "~/features/flows/components/flow-problem";
import { DiscardLocalButton } from "~/features/flows/components/local-changes";
import { OpenFlowInEditor } from "~/features/flows/components/open-flow-in-editor";
import { baseRefLabel } from "~/lib/flow-change";
import { hasLocalCopy } from "~/lib/flow-launch-from";
import { MESSAGES } from "~/lib/messages";

function EditBreadcrumb({ flow }: { flow: FlowDetail | null }) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <Link to="/flows" className="shrink-0 text-intro-muted hover:underline">
        Flows
      </Link>
      {flow !== null && (
        <>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground/60"
          />
          <Link
            to="/flows/$flowId"
            params={{ flowId: flow.id }}
            className="truncate text-intro-muted hover:underline"
          >
            {flow.name}
          </Link>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground/60"
          />
          <span className="shrink-0 text-item-title">Edit</span>
        </>
      )}
    </nav>
  );
}

function CompareWith({
  baseRef,
  changes,
  side,
  onSide,
}: {
  baseRef: string;
  changes: FlowChanges;
  side: ComparedSide;
  onSide: (side: ComparedSide) => void;
}) {
  const sides = [
    ...(changes.lastChange === null
      ? []
      : [{ side: "last" as const, label: "Before the last change" }]),
    { side: "base" as const, label: baseRef },
  ];
  return (
    <div className="flex items-center gap-3">
      <p className="text-note-muted">Compare with</p>
      <SegmentedControl size="label" aria-label="Compare with">
        {sides.map((each) => (
          <SegmentedControlItem
            key={each.side}
            type="button"
            size="label"
            aria-current={each.side === side ? "page" : undefined}
            onClick={() => {
              onSide(each.side);
            }}
          >
            {each.side === "base" ? (
              <span className="font-mono">{each.label}</span>
            ) : (
              each.label
            )}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

function Footer({
  flow,
  changes,
}: {
  flow: FlowDetail;
  changes: FlowChanges | null;
}) {
  const last = changes?.lastChange ?? null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-note-muted">
        Or change it yourself: the graph follows the file.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {last !== null && <OpenSessionLink last={last} />}
        <OpenFlowInEditor flowId={flow.id} />
        {hasLocalCopy(flow) && (
          <DiscardLocalButton flow={flow} label="Discard changes" />
        )}
        <Link
          to="/flows/$flowId"
          params={{ flowId: flow.id }}
          className={buttonVariants({ size: "sm" })}
        >
          Done
        </Link>
      </div>
    </div>
  );
}

function ComparedChanges({
  flow,
  changes,
}: {
  flow: FlowDetail;
  changes: FlowChanges;
}) {
  const [chosen, setChosen] = useState<ComparedSide | null>(null);
  const side: ComparedSide =
    chosen ?? (changes.lastChange === null ? "base" : "last");
  return (
    <div className="flex flex-col gap-3">
      <CompareWith
        baseRef={baseRefLabel(flow)}
        changes={changes}
        side={side}
        onSide={setChosen}
      />
      <ComparisonGraph flowId={flow.id} changes={changes} side={side} />
    </div>
  );
}

function ChangesView({ flow }: { flow: FlowDetail }) {
  return (
    <FlowChangesState flowId={flow.id}>
      {(changes) => <ComparedChanges flow={flow} changes={changes} />}
    </FlowChangesState>
  );
}

function EditView({ flow }: { flow: FlowDetail }) {
  const { changes } = useFlowChanges(flow.id);
  const local = hasLocalCopy(flow)
    ? "local changes, not pushed"
    : `same as ${baseRefLabel(flow)}`;
  return (
    <div className="mx-auto flex w-full max-w-240 flex-col gap-5 px-6 pt-10 pb-16">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2 font-mono">
          <PageHeader scale="view" title={flow.token} />
          <Badge variant="hint">editing</Badge>
        </div>
        <p className="font-mono text-note-muted">
          {flow.path} · {local}
        </p>
      </div>
      <ChangesView flow={flow} />
      {flow.problemDetail !== null && (
        <FlowProblem problem={flow.problemDetail} />
      )}
      <ChangeFlowCard flow={flow} />
      <Footer flow={flow} changes={changes} />
    </div>
  );
}

export function FlowEditContainer() {
  const flowId = useParams({
    from: "/_app/flows/$flowId_/edit",
    select: (params) => params.flowId,
  });
  const { flow, loading, failed } = useFlow(flowId);
  return (
    <main
      aria-label="Edit flow"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <EditBreadcrumb flow={flow} />
      </HeaderPortal>
      {flow !== null ? (
        <EditView key={flow.id} flow={flow} />
      ) : loading ? (
        <LoadingIndicator />
      ) : (
        <div className="px-4 py-3">
          <ErrorLine
            id="flow-error"
            text={MESSAGES[failed ? "FLOWS.NOT_LOADED" : "FLOW.NOT_FOUND"].text}
          />
        </div>
      )}
    </main>
  );
}

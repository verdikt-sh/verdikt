import type { FlowChanges, FlowComparison, LastFlowChange } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useFlowChanges } from "~/api/flow.queries";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { buttonVariants } from "~/components/ui/button";
import { FlowChangeGraph } from "~/features/flows/components/flow-change-graph";
import { MESSAGES } from "~/lib/messages";

export type ComparedSide = "last" | "base";

export function FlowChangesState({
  flowId,
  children,
}: {
  flowId: string;
  children: (changes: FlowChanges) => ReactNode;
}) {
  const { changes, loading, failed } = useFlowChanges(flowId);
  if (changes !== null) {
    return children(changes);
  }
  return loading ? (
    <LoadingIndicator />
  ) : (
    <ErrorLine
      id="flow-changes-error"
      text={
        MESSAGES[failed ? "FLOW.CHANGES_NOT_LOADED" : "FLOW.NO_CHANGES"].text
      }
    />
  );
}

function comparisonOf(
  changes: FlowChanges,
  side: ComparedSide,
): FlowComparison | null {
  return side === "last" && changes.lastChange !== null
    ? changes.lastChange.comparison
    : changes.base;
}

export function ComparisonGraph({
  flowId,
  changes,
  side,
}: {
  flowId: string;
  changes: FlowChanges;
  side: ComparedSide;
}) {
  const comparison = comparisonOf(changes, side);
  if (comparison !== null) {
    return <FlowChangeGraph flowId={flowId} comparison={comparison} />;
  }
  const noBaseRef = side === "base" && changes.baseRef === null;
  return (
    <p className="rounded-lg border p-6 text-center text-note-muted">
      {MESSAGES[noBaseRef ? "FLOW.NO_BASE_REF" : "FLOW.CHANGE_UNREADABLE"].text}
    </p>
  );
}

export function OpenSessionLink({ last }: { last: LastFlowChange }) {
  return (
    <Link
      to="/tasks/$taskId/sessions/$sessionId"
      params={{ taskId: last.taskId, sessionId: last.sessionId }}
      className={buttonVariants({ variant: "outline", size: "sm" })}
    >
      Open the session
    </Link>
  );
}

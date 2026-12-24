import type { FlowChanges } from "@repo/sdk";
import type { ReactNode } from "react";

import { useFlowChanges } from "~/api/flow.queries";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { FlowChangeGraph } from "~/features/flows/components/flow-change-graph";
import { MESSAGES } from "~/lib/messages";

export function FlowChangesState({
  flowId,
  children,
}: {
  flowId: string;
  children: (changes: FlowChanges) => ReactNode;
}) {
  const { changes, loading, failed } = useFlowChanges({
    id: flowId,
    taskId: null,
  });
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

export function BaseComparison({
  flowId,
  changes: { base, baseRef },
}: {
  flowId: string;
  changes: FlowChanges;
}) {
  if (base !== null) {
    return <FlowChangeGraph flowId={flowId} comparison={base} />;
  }
  return (
    <p className="rounded-lg border p-6 text-center text-note-muted">
      {
        MESSAGES[
          baseRef === null ? "FLOW.NO_BASE_REF" : "FLOW.CHANGE_UNREADABLE"
        ].text
      }
    </p>
  );
}

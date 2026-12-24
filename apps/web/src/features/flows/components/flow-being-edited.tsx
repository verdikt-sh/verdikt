import type { FlowChangesRead, FlowDetail, FlowProblemDetail } from "@repo/sdk";
import type { FlowConversation } from "@repo/sdk/task";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { useFlowChanges } from "~/api/flow.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { buttonVariants } from "~/components/ui/button";
import { Stage } from "~/components/ui/stage";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { FixWithClaude } from "~/features/flows/components/fix-with-claude";
import { FlowChangeGraph } from "~/features/flows/components/flow-change-graph";
import { FlowProblem } from "~/features/flows/components/flow-problem";
import { useFlowConversationStatus } from "~/hooks/use-flow-conversation-status";
import {
  type FlowShown,
  flowShownOf,
  workingProblemOf,
} from "~/lib/flow-change";
import { MESSAGES } from "~/lib/messages";

type FlowBeingEditedProps = {
  flowId: string;
  flow: FlowDetail | null;
  loading: boolean;
  conversation: FlowConversation | null;
};

function useLastSound(
  flow: FlowDetail | null,
  changes: FlowChangesRead,
): FlowShown | null {
  const [last, setLast] = useState({ flow, changes });
  const sound = flow !== null && workingProblemOf(flow) === null;
  if (sound && (flow !== last.flow || changes !== last.changes)) {
    setLast({ flow, changes });
  }
  const kept = sound ? { flow, changes } : last;
  return kept.flow === null || workingProblemOf(kept.flow) !== null
    ? null
    : flowShownOf(kept.flow, kept.changes);
}

function Bar({
  working,
  purpose,
  line,
  flowId,
}: {
  working: boolean;
  purpose: FlowConversation["purpose"] | null;
  line: string | null;
  flowId: string | null;
}) {
  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b px-4">
      {working ? (
        <p role="status" className="flex min-w-0 items-center gap-2">
          <UploadingSpinner className="size-3.5 text-muted-foreground" />
          <span className="truncate text-note-muted">
            {purpose === "new"
              ? "Claude is writing the flow…"
              : "Claude is changing the flow…"}
          </span>
        </p>
      ) : (
        <p aria-label="What changed" className="truncate text-note-muted">
          {line}
        </p>
      )}
      {flowId !== null && (
        <Link
          to="/flows/$flowId"
          params={{ flowId }}
          className={buttonVariants({
            variant: "ghost-muted",
            size: "sm",
            className: "-mr-2 shrink-0",
          })}
        >
          Open the flow
        </Link>
      )}
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <Stage>
      <p className="px-6 text-center text-note-muted">{children}</p>
    </Stage>
  );
}

function Problem({
  flow,
  problem,
}: {
  flow: FlowDetail;
  problem: FlowProblemDetail;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <FlowProblem
        problem={problem}
        fix={<FixWithClaude flowId={flow.id} problem={problem} />}
      />
    </div>
  );
}

function missingText(conversation: FlowConversation | null): string {
  return conversation?.written === false
    ? MESSAGES["FLOW.NOT_WRITTEN_YET"].text
    : MESSAGES["FLOW.NOT_FOUND"].text;
}

export function FlowBeingEdited({
  flowId,
  flow,
  loading,
  conversation,
}: FlowBeingEditedProps) {
  const working = useFlowConversationStatus(conversation) === "working";
  const { changes } = useFlowChanges({
    id: flowId,
    taskId: conversation?.task.id ?? null,
  });
  const shown = useLastSound(flow, changes);
  const problem = flow === null ? null : workingProblemOf(flow);

  const body = (): ReactNode => {
    if (loading) {
      return <LoadingIndicator />;
    }
    if (flow === null) {
      return <Note>{missingText(conversation)}</Note>;
    }
    if (problem !== null && !working) {
      return <Problem flow={flow} problem={problem} />;
    }
    return shown === null || shown.comparison.steps.length === 0 ? (
      <Note>{MESSAGES["FLOW.NOT_WRITTEN_YET"].text}</Note>
    ) : (
      <FlowChangeGraph
        flowId={flowId}
        comparison={shown.comparison}
        layout="filled"
      />
    );
  };

  return (
    <section
      aria-label="Flow"
      className="flex min-h-0 flex-2 flex-col border-t sm:min-w-72 sm:border-t-0 sm:border-l"
    >
      <Bar
        working={working}
        purpose={conversation?.purpose ?? null}
        line={flow === null || problem !== null ? null : (shown?.line ?? null)}
        flowId={flow === null ? null : flowId}
      />
      {body()}
    </section>
  );
}

import type { FlowChangesRead, FlowDetail, FlowProblemDetail } from "@repo/sdk";
import type { FlowConversation } from "@repo/sdk/task";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { useFlowChanges } from "~/api/flow.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { buttonVariants } from "~/components/ui/button";
import { Stage } from "~/components/ui/stage";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { FixWithAgent } from "~/features/flows/components/fix-with-agent";
import { FlowChangeGraph } from "~/features/flows/components/flow-change-graph";
import { FlowProblem } from "~/features/flows/components/flow-problem";
import { useConversationAgentName } from "~/hooks/use-conversation-agent-name";
import { useConversationStatus } from "~/hooks/use-conversation-status";
import { cn } from "~/lib/cn";
import {
  type FlowShown,
  flowShownOf,
  workingProblemOf,
  workingStepCountOf,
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
  agentName,
  purpose,
  line,
  flowId,
}: {
  working: boolean;
  agentName: string;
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
              ? `${agentName} is writing the flow…`
              : `${agentName} is changing the flow…`}
          </span>
        </p>
      ) : (
        <p
          role="note"
          aria-label="What changed"
          className="truncate text-note-muted"
        >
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
  working,
  changes,
}: {
  flow: FlowDetail;
  problem: FlowProblemDetail;
  working: boolean;
  changes: FlowChangesRead;
}) {
  const stepsShown = workingStepCountOf(flow) > 0;
  return (
    <>
      <div
        className={cn(
          "min-h-0 overflow-y-auto p-4",
          "flex-1",
          stepsShown && "@2xl:max-h-3/5 @2xl:flex-none @2xl:border-b",
        )}
      >
        <FlowProblem
          problem={problem}
          stepsShown={stepsShown}
          fix={working ? null : <FixWithAgent flowId={flow.id} />}
        />
      </div>
      {stepsShown && (
        <div className="hidden min-h-0 flex-1 flex-col @2xl:flex">
          <FlowChangeGraph
            flowId={flow.id}
            comparison={flowShownOf(flow, changes).comparison}
            layout="filled"
          />
        </div>
      )}
    </>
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
  const working = useConversationStatus(conversation) === "working";
  const agentName = useConversationAgentName(conversation);
  const { changes } = useFlowChanges({
    id: flowId,
    taskId: conversation?.task.id ?? null,
  });
  const shown = useLastSound(flow, changes);
  const problem = flow === null ? null : workingProblemOf(flow);
  const beingWritten = conversation?.purpose === "new";

  const body = (): ReactNode => {
    if (loading) {
      return <LoadingIndicator />;
    }
    if (flow === null) {
      return <Note>{missingText(conversation)}</Note>;
    }
    if (problem !== null && (!working || (shown === null && !beingWritten))) {
      return (
        <Problem
          flow={flow}
          problem={problem}
          working={working}
          changes={changes}
        />
      );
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
      className="flex min-h-0 flex-1 flex-col border-t @2xl:flex-2 @2xl:min-w-72 @2xl:border-t-0 @2xl:border-l"
    >
      {(working || loading || flow !== null) && (
        <Bar
          working={working}
          agentName={agentName ?? "The agent"}
          purpose={conversation?.purpose ?? null}
          line={
            flow === null || problem !== null ? null : (shown?.line ?? null)
          }
          flowId={flow === null ? null : flowId}
        />
      )}
      {body()}
    </section>
  );
}

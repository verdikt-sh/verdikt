import type { FlowDetail } from "@repo/sdk";
import type { FlowConversation } from "@repo/sdk/task";
import { Link, Navigate, useParams, useSearch } from "@tanstack/react-router";
import { Archive, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { useFlow } from "~/api/flow.queries";
import { useTaskList } from "~/api/task.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button, buttonVariants } from "~/components/ui/button";
import { AskChange } from "~/features/flows/components/ask-change";
import { FlowBeingEdited } from "~/features/flows/components/flow-being-edited";
import { FlowsBreadcrumb } from "~/features/flows/components/flows-breadcrumb";
import { useArchiveFlowConversation } from "~/hooks/use-archive-flow-conversation";
import { useConversationAgentName } from "~/hooks/use-conversation-agent-name";
import { openSessionAgain } from "~/hooks/use-session-statuses";
import {
  NEW_CONVERSATION,
  useShownConversationId,
  useShownFlowConversation,
} from "~/hooks/use-shown-flow-conversation";
import { useWritingAgent } from "~/hooks/use-writing-agent";
import { MESSAGES } from "~/lib/messages";
import { askWake } from "~/lib/session-wake";

type FirstOrLastProps = { flowId: string; children: ReactNode };

function NewConversation({ flowId }: { flowId: string }) {
  return (
    <Link
      to="/flows/$flowId/edit"
      params={{ flowId }}
      search={{ conversation: NEW_CONVERSATION }}
      className={buttonVariants({ variant: "ghost", size: "sm" })}
    >
      <Plus aria-hidden="true" data-icon="inline-start" />
      New conversation
    </Link>
  );
}

function EditActions({ flow }: { flow: FlowDetail | null }) {
  const conversation = useShownFlowConversation();
  const conversationId = useShownConversationId();
  const archive = useArchiveFlowConversation();
  const { none } = useWritingAgent();
  return (
    <HeaderPortal slot="actions">
      {conversationId !== null && flow !== null && !none && (
        <NewConversation flowId={flow.id} />
      )}
      {conversation !== null && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            archive(conversation);
          }}
        >
          <Archive aria-hidden="true" data-icon="inline-start" />
          Archive
        </Button>
      )}
    </HeaderPortal>
  );
}

function LastConversation({ flowId, sessionId, task }: FlowConversation) {
  useEffect(() => {
    openSessionAgain(sessionId);
    askWake(sessionId);
  }, [sessionId]);
  return (
    <Navigate
      to="/flows/$flowId/edit"
      params={{ flowId }}
      search={{ conversation: task.id }}
      replace
    />
  );
}

function LastOnArrival({
  last,
  children,
}: {
  last: FlowConversation | null;
  children: ReactNode;
}) {
  const [onArrival] = useState(last);
  return onArrival === null ? children : <LastConversation {...onArrival} />;
}

function FirstOrLast({ flowId, children }: FirstOrLastProps) {
  const asked = useSearch({
    from: "/_app/flows/$flowId_/edit",
    select: ({ conversation }) => conversation === NEW_CONVERSATION,
  });
  const { data, isPending } = useTaskList();
  if (asked) {
    return children;
  }
  if (isPending) {
    return <LoadingIndicator />;
  }
  return (
    <LastOnArrival
      key={flowId}
      last={
        data?.flowConversations.find(
          (conversation) => conversation.flowId === flowId,
        ) ?? null
      }
    >
      {children}
    </LastOnArrival>
  );
}

function FirstRequest({
  flow,
  loading,
  failed,
}: {
  flow: FlowDetail | null;
  loading: boolean;
  failed: boolean;
}) {
  if (loading) {
    return <LoadingIndicator />;
  }
  if (flow === null) {
    return (
      <div className="px-4 py-3">
        <ErrorLine
          id="flow-error"
          text={MESSAGES[failed ? "FLOWS.NOT_LOADED" : "FLOW.NOT_FOUND"].text}
        />
      </div>
    );
  }
  return <AskChange key={flow.id} flow={flow} />;
}

export function FlowEditContainer({
  conversation,
}: {
  conversation: ReactNode;
}) {
  const flowId = useParams({
    from: "/_app/flows/$flowId_/edit",
    select: (params) => params.flowId,
  });
  const { flow, loading, failed } = useFlow(flowId);
  const conversationId = useShownConversationId();
  const shown = useShownFlowConversation();
  const agentName = useConversationAgentName(shown);
  const editWithAgent = agentName === null ? "Edit" : `Edit with ${agentName}`;
  const name = flow?.name ?? shown?.flowName ?? null;
  return (
    <main
      aria-label={editWithAgent}
      className="@container flex h-full min-h-0 min-w-0 flex-1 bg-background"
    >
      <HeaderPortal slot="title">
        <FlowsBreadcrumb
          through={
            name === null
              ? null
              : { name, flowId: shown?.written === false ? null : flowId }
          }
          here={editWithAgent}
        />
      </HeaderPortal>
      <EditActions flow={flow} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col @2xl:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col @2xl:flex-3">
          {conversationId === null ? (
            <FirstOrLast flowId={flowId}>
              <FirstRequest flow={flow} loading={loading} failed={failed} />
            </FirstOrLast>
          ) : (
            conversation
          )}
        </div>
        <FlowBeingEdited
          key={`${flowId} ${conversationId ?? ""}`}
          flowId={flowId}
          flow={flow}
          loading={loading}
          conversation={shown}
        />
      </div>
    </main>
  );
}

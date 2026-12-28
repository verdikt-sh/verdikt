import type { ToolConversation } from "@repo/sdk/task";
import { Link, Navigate, useSearch } from "@tanstack/react-router";
import { Archive, Plus } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { useTaskList } from "~/api/task.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button, buttonVariants } from "~/components/ui/button";
import { AskToolChange } from "~/features/tools/components/ask-tool-change";
import { NoSuchTool } from "~/features/tools/components/no-such-tool";
import { ToolBeingEdited } from "~/features/tools/components/tool-being-edited";
import { ToolsBreadcrumb } from "~/features/tools/components/tools-breadcrumb";
import { useArchiveToolConversation } from "~/hooks/use-archive-tool-conversation";
import { useConversationAgentName } from "~/hooks/use-conversation-agent-name";
import { openSessionAgain } from "~/hooks/use-session-statuses";
import {
  NEW_CONVERSATION,
  useShownConversationId,
} from "~/hooks/use-shown-flow-conversation";
import { useShownToolConversation } from "~/hooks/use-shown-tool-conversation";
import { useToolOnScreen } from "~/hooks/use-tool-on-screen";
import { useWritingAgent } from "~/hooks/use-writing-agent";
import { askWake } from "~/lib/session-wake";
import { isInToolSearch, type ListedTool, toolSearchIn } from "~/lib/tool-ref";

function EditActions({
  listed,
  conversation,
}: {
  listed: ListedTool | null;
  conversation: ToolConversation | null;
}) {
  const conversationId = useShownConversationId();
  const archive = useArchiveToolConversation();
  const { none } = useWritingAgent();
  return (
    <HeaderPortal slot="actions">
      {conversationId !== null && listed !== null && !none && (
        <Link
          to="/flows/tools/edit/$"
          params={{ _splat: listed.tool.name }}
          search={{
            ...toolSearchIn(listed.repoId),
            conversation: NEW_CONVERSATION,
          }}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <Plus aria-hidden="true" data-icon="inline-start" />
          New conversation
        </Link>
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

function LastConversation({
  toolName,
  repoId,
  sessionId,
  task,
}: ToolConversation) {
  useEffect(() => {
    openSessionAgain(sessionId);
    askWake(sessionId);
  }, [sessionId]);
  return (
    <Navigate
      to="/flows/tools/edit/$"
      params={{ _splat: toolName }}
      search={{ ...toolSearchIn(repoId), conversation: task.id }}
      replace
    />
  );
}

function LastOnArrival({
  last,
  children,
}: {
  last: ToolConversation | null;
  children: ReactNode;
}) {
  const [onArrival] = useState(last);
  return onArrival === null ? children : <LastConversation {...onArrival} />;
}

function LastOrFirst({
  name,
  address,
  children,
}: {
  name: string;
  address: string;
  children: ReactNode;
}) {
  const { repo, conversation } = useSearch({
    from: "/_app/flows/tools/edit/$",
  });
  const { data, isPending } = useTaskList();
  if (conversation === NEW_CONVERSATION) {
    return children;
  }
  if (isPending) {
    return <LoadingIndicator />;
  }
  return (
    <LastOnArrival
      key={address}
      last={
        data?.toolConversations.find(
          ({ toolName, repoId }) =>
            toolName === name && isInToolSearch(repoId, repo),
        ) ?? null
      }
    >
      {children}
    </LastOnArrival>
  );
}

export function ToolEditContainer({
  conversation: terminal,
  script,
}: {
  conversation: ReactNode;
  script: ReactNode;
}) {
  const { name, address, listed, loading, failed } = useToolOnScreen();
  const conversationId = useShownConversationId();
  const conversation = useShownToolConversation();
  const agentName = useConversationAgentName(conversation);
  const editWithAgent = agentName === null ? "Edit" : `Edit with ${agentName}`;

  const beside = (left: ReactNode): ReactNode => (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col @2xl:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col @2xl:flex-3">
        {left}
      </div>
      <ToolBeingEdited
        key={address}
        listed={listed}
        loading={loading}
        conversation={conversation}
        script={script}
      />
    </div>
  );

  const first = (): ReactNode => {
    if (loading) {
      return <LoadingIndicator />;
    }
    return listed === null ? (
      <NoSuchTool failed={failed} />
    ) : (
      beside(<AskToolChange key={address} listed={listed} />)
    );
  };

  return (
    <main
      aria-label={editWithAgent}
      className="@container flex h-full min-h-0 min-w-0 flex-1 bg-background"
    >
      <HeaderPortal slot="title">
        {listed === null ? (
          <ToolsBreadcrumb here={name} />
        ) : (
          <ToolsBreadcrumb through={listed} here={editWithAgent} />
        )}
      </HeaderPortal>
      <EditActions listed={listed} conversation={conversation} />
      {conversationId === null ? (
        <LastOrFirst name={name} address={address}>
          {first()}
        </LastOrFirst>
      ) : (
        beside(terminal)
      )}
    </main>
  );
}

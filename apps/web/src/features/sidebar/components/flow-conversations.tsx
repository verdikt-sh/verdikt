import type { FlowConversation } from "@repo/sdk/task";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { useTaskList } from "~/api/task.queries";
import { StatusGlyph } from "~/components/status-glyph";
import { Button } from "~/components/ui/button";
import {
  openSessionAgain,
  useSessionStatus,
} from "~/hooks/use-session-statuses";
import { useShownConversationId } from "~/hooks/use-shown-flow-conversation";
import { formatCount } from "~/lib/number-format";
import { SESSION_STATUS_LOOK } from "~/lib/session-status";
import { askWake } from "~/lib/session-wake";

type ConversationRowProps = {
  conversation: FlowConversation;
  selected: boolean;
  onOpen: () => void;
};

const NO_SESSION = { id: "", status: "idle", markedUnread: false } as const;

function ConversationRow({
  conversation,
  selected,
  onOpen,
}: ConversationRowProps) {
  const { task, flowId, flowName, request, sessionId } = conversation;
  const status = useSessionStatus(
    task.sessions.find(({ id }) => id === sessionId) ?? NO_SESSION,
  );
  return (
    <li>
      <Link
        to="/flows/$flowId/edit"
        params={{ flowId }}
        search={{ conversation: task.id }}
        aria-current={selected ? "page" : undefined}
        title={`/${flowName} ${request}`}
        data-bold={SESSION_STATUS_LOOK[status].title === "bold" || undefined}
        className="group/row flex h-7 items-center gap-1.5 rounded-md px-1.5 text-row outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground"
        onClick={onOpen}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          <StatusGlyph status={status} />
        </span>
        <span className="max-w-1/2 shrink-0 truncate font-mono group-data-bold/row:font-semibold">
          /{flowName}
        </span>
        <span className="min-w-0 truncate text-row-muted">{request}</span>
      </Link>
    </li>
  );
}

export function FlowConversations() {
  const conversations = useTaskList().data?.flowConversations ?? [];
  const shown = useShownConversationId();
  const [folded, setFolded] = useState(false);
  if (conversations.length === 0) {
    return null;
  }
  return (
    <section
      aria-label="Flow conversations"
      className="flex flex-col border-t px-2 py-1.5"
    >
      <Button
        variant="sidebar-nav-muted"
        size="sm"
        aria-expanded={!folded}
        className="justify-start"
        onClick={() => {
          setFolded(!folded);
        }}
      >
        Flow conversations
        <span className="font-normal text-muted-foreground/70 tabular-nums">
          {formatCount(conversations.length)}
        </span>
        <ChevronDown
          aria-hidden="true"
          data-folded={folded || undefined}
          className="size-3.5 transition-transform duration-100 data-folded:-rotate-90"
        />
      </Button>
      {!folded && (
        <ul
          aria-label="Flow conversations"
          className="flex max-h-49 flex-col gap-px overflow-y-auto"
        >
          {conversations.map((conversation) => (
            <ConversationRow
              key={conversation.task.id}
              conversation={conversation}
              selected={conversation.task.id === shown}
              onOpen={() => {
                openSessionAgain(conversation.sessionId);
                askWake(conversation.sessionId);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

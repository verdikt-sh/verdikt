import type { FlowConversation } from "@repo/sdk/task";
import { Link } from "@tanstack/react-router";
import { Archive, ChevronDown } from "lucide-react";
import { useState } from "react";

import { useTaskList } from "~/api/task.queries";
import { StatusGlyph } from "~/components/status-glyph";
import { Button } from "~/components/ui/button";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { VirtualList } from "~/components/virtual-list";
import {
  readConversationsFolded,
  writeConversationsFolded,
} from "~/features/sidebar/lib/conversations-folded";
import { useArchiveFlowConversation } from "~/hooks/use-archive-flow-conversation";
import { useFlowConversationStatus } from "~/hooks/use-flow-conversation-status";
import {
  openSessionAgain,
  useSessionsNeed,
} from "~/hooks/use-session-statuses";
import { useShownConversationId } from "~/hooks/use-shown-flow-conversation";
import { formatCount } from "~/lib/number-format";
import { SESSION_STATUS_LOOK } from "~/lib/session-status";
import { askWake } from "~/lib/session-wake";
import { askTerminalOf } from "~/lib/terminal-focus";

const ROW_HEIGHT = 28;

const ROW_GAP = 1;

type ConversationRowProps = {
  conversation: FlowConversation;
  selected: boolean;
  onOpen: () => void;
  onFocus: () => void;
};

function conversationKey({ task }: FlowConversation): string {
  return task.id;
}

function conversationHeight(): number {
  return ROW_HEIGHT;
}

function ConversationRow({
  conversation,
  selected,
  onOpen,
  onFocus,
}: ConversationRowProps) {
  const { task, flowId, flowName, request } = conversation;
  const status = useFlowConversationStatus(conversation);
  const archive = useArchiveFlowConversation();
  return (
    <div role="listitem" className="group/row relative">
      <Link
        to="/flows/$flowId/edit"
        params={{ flowId }}
        search={{ conversation: task.id }}
        aria-current={selected ? "page" : undefined}
        title={`/${flowName} ${request}`}
        data-bold={SESSION_STATUS_LOOK[status].title === "bold" || undefined}
        className="group/link flex h-7 items-center gap-1.5 rounded-md px-1.5 group-focus-within/row:pr-7 group-hover/row:pr-7 text-row outline-none group-hover/row:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground"
        onClick={onOpen}
        onFocus={onFocus}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          <StatusGlyph status={status} />
        </span>
        <span className="max-w-1/2 shrink-0 truncate font-mono group-data-bold/link:font-semibold">
          /{flowName}
        </span>
        <span className="min-w-0 truncate text-row-muted">{request}</span>
      </Link>
      <span className="absolute inset-y-0 right-1 flex items-center opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
        <Button
          variant="ghost-muted"
          size="icon-xs"
          aria-label={`Archive the conversation on /${flowName}`}
          title="Archive"
          onFocus={onFocus}
          onClick={() => {
            archive(conversation);
          }}
        >
          <Archive aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}

function FoldedNeed({
  conversations,
}: {
  conversations: readonly FlowConversation[];
}) {
  const need = useSessionsNeed(
    conversations.flatMap(({ task, sessionId }) =>
      task.sessions.filter(({ id }) => id === sessionId),
    ),
  );
  if (need === null) {
    return null;
  }
  return (
    <span className="ml-auto flex items-center">
      {need === "needs-input" ? (
        <span className="text-detail text-warning">Needs you</span>
      ) : (
        <span role="img" aria-label="Claude is working on a flow">
          <UploadingSpinner className="size-3.5" />
        </span>
      )}
    </span>
  );
}

export function FlowConversations() {
  const conversations = useTaskList().data?.flowConversations ?? [];
  const shown = useShownConversationId();
  const [focused, setFocused] = useState<string | null>(null);
  const [folded, setFolded] = useState(readConversationsFolded);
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
          writeConversationsFolded(!folded);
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
        {folded && <FoldedNeed conversations={conversations} />}
      </Button>
      {!folded && (
        <VirtualList
          role="list"
          aria-label="Flow conversations"
          className="max-h-49 overflow-y-auto"
          rows={conversations}
          rowKey={conversationKey}
          rowHeight={conversationHeight}
          gap={ROW_GAP}
          keepMounted={[shown, focused].filter((id) => id !== null)}
          keepVisible={null}
          renderRow={(conversation) => (
            <ConversationRow
              conversation={conversation}
              selected={conversation.task.id === shown}
              onOpen={() => {
                askTerminalOf(conversation.sessionId);
                openSessionAgain(conversation.sessionId);
                askWake(conversation.sessionId);
              }}
              onFocus={() => {
                setFocused(conversation.task.id);
              }}
            />
          )}
        />
      )}
    </section>
  );
}

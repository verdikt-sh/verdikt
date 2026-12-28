import type { Task } from "@repo/sdk";
import { Link, type LinkProps } from "@tanstack/react-router";
import { Archive, ChevronDown } from "lucide-react";
import { useState } from "react";

import { StatusGlyph } from "~/components/status-glyph";
import { Button } from "~/components/ui/button";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { VirtualList } from "~/components/virtual-list";
import {
  readConversationsFolded,
  writeConversationsFolded,
} from "~/features/sidebar/lib/conversations-folded";
import { useConversationStatus } from "~/hooks/use-conversation-status";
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

type ListedConversation = { task: Task; sessionId: string; request: string };

type ConversationGroupProps<Conversation extends ListedConversation> = {
  kind: "flow" | "tool";
  conversations: readonly Conversation[];
  nameOf: (conversation: Conversation) => string;
  linkTo: (
    conversation: Conversation,
  ) => Pick<LinkProps, "to" | "params" | "search">;
  onArchive: (conversation: Conversation) => void;
};

const WORDS = {
  flow: {
    title: "Flow conversations",
    working: "An agent is working on a flow",
  },
  tool: {
    title: "Tool conversations",
    working: "An agent is working on a tool",
  },
} as const;

type ConversationRowProps = {
  conversation: ListedConversation;
  name: string;
  link: Pick<LinkProps, "to" | "params" | "search">;
  selected: boolean;
  onOpen: () => void;
  onFocus: () => void;
  onArchive: () => void;
};

function conversationKey({ task }: ListedConversation): string {
  return task.id;
}

function conversationHeight(): number {
  return ROW_HEIGHT;
}

function ConversationRow({
  conversation,
  name,
  link,
  selected,
  onOpen,
  onFocus,
  onArchive,
}: ConversationRowProps) {
  const { request } = conversation;
  const status = useConversationStatus(conversation);
  return (
    <div role="listitem" className="group/row relative">
      <Link
        {...link}
        aria-current={selected ? "page" : undefined}
        title={`${name} ${request}`}
        data-bold={SESSION_STATUS_LOOK[status].title === "bold" || undefined}
        className="group/link flex h-7 items-center gap-1.5 rounded-md px-1.5 group-focus-within/row:pr-7 group-hover/row:pr-7 text-row outline-none group-hover/row:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground"
        onClick={onOpen}
        onFocus={onFocus}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          <StatusGlyph status={status} />
        </span>
        <span className="max-w-1/2 shrink-0 truncate font-mono group-data-bold/link:font-semibold">
          {name}
        </span>
        <span className="min-w-0 truncate text-row-muted">{request}</span>
      </Link>
      <span className="absolute inset-y-0 right-1 flex items-center opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
        <Button
          variant="ghost-muted"
          size="icon-xs"
          aria-label={`Archive the conversation on ${name}`}
          title="Archive"
          onFocus={onFocus}
          onClick={onArchive}
        >
          <Archive aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}

function FoldedNeed({
  conversations,
  working,
}: {
  conversations: readonly ListedConversation[];
  working: string;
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
        <span role="img" aria-label={working}>
          <UploadingSpinner className="size-3.5" />
        </span>
      )}
    </span>
  );
}

export function ConversationGroup<Conversation extends ListedConversation>({
  kind,
  conversations,
  nameOf,
  linkTo,
  onArchive,
}: ConversationGroupProps<Conversation>) {
  const shown = useShownConversationId();
  const [focused, setFocused] = useState<string | null>(null);
  const [folded, setFolded] = useState(() => readConversationsFolded(kind));
  const { title, working } = WORDS[kind];
  if (conversations.length === 0) {
    return null;
  }
  return (
    <section aria-label={title} className="flex flex-col border-t px-2 py-1.5">
      <Button
        variant="sidebar-nav-muted"
        size="sm"
        aria-expanded={!folded}
        className="justify-start"
        onClick={() => {
          setFolded(!folded);
          writeConversationsFolded(kind, !folded);
        }}
      >
        {title}
        <span className="font-normal text-muted-foreground/70 tabular-nums">
          {formatCount(conversations.length)}
        </span>
        <ChevronDown
          aria-hidden="true"
          data-folded={folded || undefined}
          className="size-3.5 transition-transform duration-100 data-folded:-rotate-90"
        />
        {folded && (
          <FoldedNeed conversations={conversations} working={working} />
        )}
      </Button>
      {!folded && (
        <VirtualList
          role="list"
          aria-label={title}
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
              name={nameOf(conversation)}
              link={linkTo(conversation)}
              selected={conversation.task.id === shown}
              onOpen={() => {
                askTerminalOf(conversation.sessionId);
                openSessionAgain(conversation.sessionId);
                askWake(conversation.sessionId);
              }}
              onFocus={() => {
                setFocused(conversation.task.id);
              }}
              onArchive={() => {
                onArchive(conversation);
              }}
            />
          )}
        />
      )}
    </section>
  );
}

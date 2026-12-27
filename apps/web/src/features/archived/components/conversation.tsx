import type {
  ConversationMessage,
  ConversationRead,
  DownloadConversationInput,
} from "@repo/sdk/archive";
import { Info, Lock } from "lucide-react";
import { useEffect, useRef } from "react";

import {
  type OpenedConversation,
  useOpenedConversation,
} from "~/api/archive.queries";
import { ArchivedNote } from "~/components/app-shell/archived-page-state";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Banner } from "~/components/ui/banner";
import {
  MeasuredVirtualList,
  type MeasuredVirtualListHandle,
} from "~/components/virtual-list";
import { useOrganisationName } from "~/hooks/use-organisation-name";
import { cn } from "~/lib/cn";
import { messageText } from "~/lib/message-text";
import { type MessageCode, MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type SaidMessage = ConversationMessage & { key: string };

type Closed = Extract<OpenedConversation, { kind: "closed" }>;

const CLOSED: Record<Closed["why"], { text: MessageCode; retry: boolean }> = {
  "app-outdated": { text: "ARCHIVED.CONVERSATION_APP_OUTDATED", retry: false },
  corrupted: { text: "ARCHIVED.CONVERSATION_CORRUPTED", retry: true },
  "not-downloaded": {
    text: "ARCHIVED.CONVERSATION_NOT_DOWNLOADED",
    retry: true,
  },
  "not-here": { text: "ARCHIVED.CONVERSATION_NOT_HERE", retry: false },
  "not-kept": { text: "ARCHIVED.CONVERSATION_NOT_KEPT", retry: false },
  pruned: { text: "ARCHIVED.CONVERSATION_PRUNED", retry: false },
  "server-away": { text: "ARCHIVED.UNREACHABLE", retry: true },
  "server-outdated": {
    text: "ARCHIVED.CONVERSATION_SERVER_OUTDATED",
    retry: false,
  },
  "signed-out": { text: "ARCHIVED.CONVERSATION_SIGNED_OUT", retry: false },
  unchecked: { text: "ARCHIVED.CONVERSATION_UNCHECKED", retry: true },
  "too-large": { text: "ARCHIVED.CONVERSATION_TOO_LARGE", retry: false },
};

const SPEAKERS = {
  user: { name: "You", mark: "❯", row: "bg-muted/60" },
  assistant: { name: "Agent", mark: "⏺", row: "" },
} as const;

const LINE_HEIGHT = 20;
const LINE_LENGTH = 90;
const ROW_PADDING = 16;

function keyOf({ key }: SaidMessage): string {
  return key;
}

function heightOf({ text }: SaidMessage): number {
  const lines = text
    .split("\n")
    .reduce((sum, line) => sum + 1 + Math.floor(line.length / LINE_LENGTH), 0);
  return lines * LINE_HEIGHT + ROW_PADDING;
}

function renderMessage({ from, text }: SaidMessage) {
  const { name, mark, row } = SPEAKERS[from];
  return (
    <div className={cn("flex gap-2.5 px-4 py-2 font-mono text-row", row)}>
      <span aria-hidden="true" className="shrink-0 text-muted-foreground">
        {mark}
      </span>
      <span className="sr-only">{name}: </span>
      <p className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">{text}</p>
    </div>
  );
}

function Messages({ messages }: { messages: readonly SaidMessage[] }) {
  const list = useRef<MeasuredVirtualListHandle>(null);
  const last = messages.at(-1)?.key ?? null;
  useEffect(() => {
    if (last !== null) list.current?.scrollToKey(last, { align: "start" });
  }, [last]);
  return (
    <MeasuredVirtualList
      handle={list}
      role="log"
      aria-label="Conversation"
      tabIndex={0}
      rows={messages}
      rowKey={keyOf}
      estimateHeight={heightOf}
      renderRow={renderMessage}
      paddingStart={8}
      paddingEnd={8}
      className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
    />
  );
}

function ClosedConversation({ why, orgId, tryAgain }: Closed) {
  const organisation = useOrganisationName(orgId);
  const { text, retry } = CLOSED[why];
  return (
    <ArchivedNote
      text={messageText(text, { organisation, device: THIS_DEVICE.device })}
      {...(retry ? { onRetry: tryAgain } : {})}
    />
  );
}

function Downloading({ orgId }: { orgId: string | null }) {
  const organisation = useOrganisationName(orgId);
  return (
    <ArchivedNote
      busy
      text={messageText("ARCHIVED.DOWNLOADING", { organisation })}
    />
  );
}

export function Conversation(at: DownloadConversationInput) {
  const opened = useOpenedConversation(at);
  switch (opened.kind) {
    case "loading":
      return <LoadingIndicator />;
    case "not-loaded":
      return (
        <ArchivedNote
          text={MESSAGES["ARCHIVED.CONVERSATION_NOT_LOADED"].text}
        />
      );
    case "downloading":
      return <Downloading orgId={opened.orgId} />;
    case "closed":
      return <ClosedConversation {...opened} />;
    case "read":
      return <Said conversation={opened.conversation} />;
  }
}

function Said({
  conversation: { messages, whole },
}: {
  conversation: NonNullable<ConversationRead>;
}) {
  if (messages.length === 0) {
    return <ArchivedNote text={MESSAGES["ARCHIVED.CONVERSATION_EMPTY"].text} />;
  }
  return (
    <>
      {!whole && (
        <Banner
          tone="muted"
          role="status"
          icon={<Info aria-hidden="true" />}
          title={MESSAGES["ARCHIVED.CONVERSATION_CUT"].text}
        />
      )}
      <Messages
        messages={messages.map((message, index) => ({
          ...message,
          key: String(index),
        }))}
      />
      <Banner
        tone="muted"
        role="status"
        edge="bottom"
        fit="wrap"
        icon={<Lock aria-hidden="true" />}
        title={MESSAGES["ARCHIVED.CONVERSATION_READ_ONLY"].text}
      />
    </>
  );
}

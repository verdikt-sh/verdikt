import type { ConversationMessage } from "@repo/sdk/archive";
import { Info, Lock } from "lucide-react";
import { useEffect, useRef } from "react";

import { useSessionConversation } from "~/api/archive.queries";
import { ArchivedNote } from "~/components/app-shell/archived-page-state";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Banner } from "~/components/ui/banner";
import {
  MeasuredVirtualList,
  type MeasuredVirtualListHandle,
} from "~/components/virtual-list";
import { cn } from "~/lib/cn";
import { messageText } from "~/lib/message-text";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type Said = ConversationMessage & { key: string };

const SPEAKERS = {
  user: { name: "You", mark: "❯", row: "bg-muted/60" },
  assistant: { name: "Agent", mark: "⏺", row: "" },
} as const;

const LINE_HEIGHT = 20;
const LINE_LENGTH = 90;
const ROW_PADDING = 16;

function keyOf({ key }: Said): string {
  return key;
}

function heightOf({ text }: Said): number {
  const lines = text
    .split("\n")
    .reduce((sum, line) => sum + 1 + Math.floor(line.length / LINE_LENGTH), 0);
  return lines * LINE_HEIGHT + ROW_PADDING;
}

function renderMessage({ from, text }: Said) {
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

function Messages({ messages }: { messages: readonly Said[] }) {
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

export function Conversation({ sessionId }: { sessionId: string }) {
  const read = useSessionConversation(sessionId);
  if (read.data === undefined) {
    return read.isError ? (
      <ArchivedNote text={MESSAGES["ARCHIVED.CONVERSATION_NOT_LOADED"].text} />
    ) : (
      <LoadingIndicator />
    );
  }
  if (read.data === null) {
    return (
      <ArchivedNote
        text={messageText("ARCHIVED.CONVERSATION_NOT_HERE", {
          device: THIS_DEVICE.device,
        })}
      />
    );
  }
  const { messages, whole } = read.data;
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

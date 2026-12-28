import type { UnsentItem } from "@repo/sdk";
import { CloudOff } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { RetryButton } from "~/components/retry-button";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { NotSentRow } from "~/features/settings/components/not-sent-row";
import { useFocusMovesOn } from "~/hooks/use-focus-moves-on";
import { formatCount } from "~/lib/number-format";
import { formatNotReached, formatWaitingHere } from "~/lib/unsent-item";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

const SHOWN_AT_ONCE = 20;

type NotSentCardProps = {
  count: number;
  trouble: boolean;
  offline: boolean;
  items: readonly UnsentItem[] | null;
  failed: boolean;
  retrying: boolean;
  onRetryAll: () => void;
  onReadAgain: () => void;
};

function useFocusStaysIn() {
  const list = useRef<HTMLUListElement>(null);
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (focused.current?.isConnected === false) {
      focused.current = null;
      if (document.activeElement === document.body) {
        list.current?.querySelector("button")?.focus();
      }
    }
  });
  return {
    ref: list,
    onFocus: (event: React.FocusEvent) => {
      focused.current = event.target;
    },
  };
}

function Rows({ items }: { items: readonly UnsentItem[] }) {
  const [most, setMost] = useState(SHOWN_AT_ONCE);
  const shown = items.slice(0, most);
  const focus = useFocusStaysIn();
  return (
    <>
      <ul {...focus} aria-label="Changes not sent" className="divide-y">
        {shown.map((item) => (
          <NotSentRow key={item.id} item={item} />
        ))}
      </ul>
      {shown.length < items.length && (
        <div className="flex items-center justify-between gap-4 px-4 py-2">
          <span className="text-item-detail-muted tabular-nums">
            {formatCount(shown.length)} of {formatCount(items.length)} shown
          </span>
          <Button
            variant="ghost-muted"
            size="sm"
            onClick={() => {
              setMost(most + SHOWN_AT_ONCE);
            }}
          >
            Show more
          </Button>
        </div>
      )}
    </>
  );
}

function Loading({ count }: { count: number }) {
  return (
    <ul aria-busy="true" aria-label="Changes not sent" className="divide-y">
      {Array.from({ length: Math.min(count, SHOWN_AT_ONCE) }, (_row, index) => (
        <li key={index} className="h-18" />
      ))}
    </ul>
  );
}

function saidOf({
  count,
  trouble,
  offline,
}: Pick<NotSentCardProps, "count" | "trouble" | "offline">): string {
  if (offline) {
    return `${formatWaitingHere(count)} until the server is back.`;
  }
  return trouble
    ? `${formatWaitingHere(count)}. Verdikt keeps trying, and still receives your team’s work.`
    : `${formatNotReached(count)}.`;
}

function pageTitle(card: HTMLElement): HTMLElement | null {
  return card.parentElement?.querySelector("h1") ?? null;
}

export function NotSentCard({
  count,
  trouble,
  offline,
  items,
  failed,
  retrying,
  onRetryAll,
  onReadAgain,
}: NotSentCardProps) {
  const several =
    items !== null && items.filter(({ retryable }) => retryable).length > 1;
  const { near: card } = useFocusMovesOn(pageTitle);
  let body: ReactNode = null;
  if (!trouble) {
    if (items !== null) {
      body = <Rows items={items} />;
    } else if (failed) {
      body = (
        <div className="flex items-center justify-between gap-4 px-4 py-2.5">
          <span className="text-item-detail-muted">{UNSENT_TEXTS.unread}</span>
          <Button variant="outline" size="sm" onClick={onReadAgain}>
            Read again
          </Button>
        </div>
      );
    } else {
      body = <Loading count={count} />;
    }
  }
  return (
    <Card
      ref={card}
      size="list"
      role="group"
      aria-label={UNSENT_TEXTS.mark}
      className="mb-6"
    >
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 px-4 py-3">
        <div className="flex min-w-0 flex-1 basis-64 gap-2.5">
          <span className="flex h-4.5 items-center">
            <CloudOff
              aria-hidden="true"
              className="size-3.5 shrink-0 text-warning"
            />
          </span>
          <div className="min-w-0">
            <div className="text-item-title">
              {trouble && !offline
                ? "The server has trouble saving"
                : UNSENT_TEXTS.mark}
            </div>
            <p role="status" className="mt-0.5 text-item-detail-muted">
              {saidOf({ count, trouble, offline })}
            </p>
          </div>
        </div>
        {!offline && (trouble || several) && (
          <RetryButton busy={retrying} onClick={onRetryAll}>
            {trouble ? "Retry" : "Retry all"}
          </RetryButton>
        )}
      </div>
      {body}
    </Card>
  );
}

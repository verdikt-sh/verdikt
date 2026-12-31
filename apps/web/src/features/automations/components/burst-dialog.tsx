import type { AnswerBurstInput, TriggerEvent } from "@repo/sdk";
import { type KeyboardEvent, useId, useRef, useState } from "react";

import { useAnswerBurst } from "~/api/trigger.mutations";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { FieldLabel } from "~/components/ui/field";
import { whoOf } from "~/features/automations/lib/trigger-words";
import { useConfirmDialog } from "~/hooks/use-confirm";
import { useNow } from "~/hooks/use-now";
import { formatCount } from "~/lib/format";
import { momentWords } from "~/lib/moment";
import { notify, notifyFailure } from "~/lib/notify";

type BurstDialogProps = {
  automationId: string;
  burstAt: string;
  events: readonly TriggerEvent[];
  asked: number;
  onClose: () => void;
};

type EventChoiceProps = {
  event: TriggerEvent;
  chosen: boolean;
  tabbable: boolean;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onChoose: (chosen: boolean) => void;
};

function EventChoice({
  event,
  chosen,
  tabbable,
  onFocus,
  onKeyDown,
  onChoose,
}: EventChoiceProps) {
  const now = useNow();
  const id = useId();
  const who = whoOf(event);
  return (
    <div className="relative flex min-h-9 items-center gap-3 px-3 py-1.5 hover:bg-accent/50">
      <Checkbox
        id={id}
        checked={chosen}
        tabIndex={tabbable ? 0 : -1}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        onCheckedChange={(checked) => {
          onChoose(checked === true);
        }}
      />
      <FieldLabel
        htmlFor={id}
        tone="item"
        className="min-w-0 flex-1 cursor-pointer after:absolute after:inset-0"
      >
        <span className="flex min-w-0 flex-1 flex-col @md:flex-row @md:items-baseline @md:gap-3">
          <span className="min-w-0 truncate @md:flex-1" title={event.title}>
            {event.title}
          </span>{" "}
          <span className="flex min-w-0 gap-2 text-note-muted @md:shrink-0">
            {who !== null && <span className="max-w-40 truncate">{who}</span>}{" "}
            <span className="shrink-0 tabular-nums">
              {momentWords(new Date(event.at), now)}
            </span>
          </span>
        </span>
      </FieldLabel>
    </div>
  );
}

function nextIndex(
  key: string,
  { at, last }: { at: number; last: number },
): number | null {
  switch (key) {
    case "ArrowDown":
      return Math.min(at + 1, last);
    case "ArrowUp":
      return Math.max(at - 1, 0);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

function EventChoices({
  events,
  chosen,
  onChoose,
}: {
  events: readonly TriggerEvent[];
  chosen: ReadonlySet<string>;
  onChoose: (id: string, chosen: boolean) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const move = (event: KeyboardEvent): void => {
    const to = nextIndex(event.key, { at, last: events.length - 1 });
    if (to === null) {
      return;
    }
    event.preventDefault();
    list.current
      ?.querySelectorAll<HTMLElement>("[role=checkbox]")
      .item(to)
      .focus();
  };
  return (
    <div ref={list} role="group" aria-label="New events" className="divide-y">
      {events.map((event, index) => (
        <EventChoice
          key={event.id}
          event={event}
          chosen={chosen.has(event.id)}
          tabbable={index === at}
          onFocus={() => {
            setAt(index);
          }}
          onKeyDown={move}
          onChoose={(isChosen) => {
            onChoose(event.id, isChosen);
          }}
        />
      ))}
    </div>
  );
}

export function BurstDialog({
  automationId: id,
  burstAt,
  events,
  asked,
  onClose,
}: BurstDialogProps) {
  const answer = useAnswerBurst();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const eventIds = events.flatMap((event) =>
    chosen.has(event.id) ? event.id : [],
  );
  const { length: count } = eventIds;
  const more = asked - events.length;
  const pending = answer.isPending;

  const send = (start: AnswerBurstInput["start"]): void => {
    if (pending) {
      return;
    }
    answer
      .mutateAsync({ id, burstAt, start })
      .then(({ outcome }) => {
        if (outcome === "gone") {
          notify("BURST.GONE");
        }
        onClose();
      })
      .catch((error: unknown) => {
        notifyFailure(error, "BURST.NOT_ANSWERED");
      });
  };
  const startChosen = (): void => {
    send({ kind: "chosen", eventIds });
  };
  useConfirmDialog(startChosen, count > 0 && !pending);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent size="script" layout="flush" returnFocusTo={opener}>
        <DialogHeader>
          <DialogTitle size="script">
            {formatCount(asked)} new events at once
          </DialogTitle>
          <DialogDescription size="script">
            Those you start run one at a time, 20 an hour at most. Those you
            leave out never come back.
          </DialogDescription>
        </DialogHeader>
        <div className="@container min-h-0 overflow-y-auto px-5">
          <Card edge="border" size="list">
            <EventChoices
              events={events}
              chosen={chosen}
              onChoose={(eventId, isChosen) => {
                setChosen((known) => {
                  const next = new Set(known);
                  if (isChosen) {
                    next.add(eventId);
                  } else {
                    next.delete(eventId);
                  }
                  return next;
                });
              }}
            />
          </Card>
        </div>
        {more > 0 && (
          <p className="px-5 pt-3 text-note-muted">
            and {formatCount(more)} more, older. Start all starts them too.
          </p>
        )}
        <DialogFooter className="flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              send({ kind: "none" });
            }}
          >
            Start none
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              send({ kind: "all" });
            }}
          >
            Start all
          </Button>
          <Button
            size="sm"
            disabled={count === 0 || pending}
            aria-busy={pending ? true : undefined}
            onClick={startChosen}
          >
            {count === 0
              ? "Start chosen"
              : `Start ${formatCount(count)} chosen`}
            <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

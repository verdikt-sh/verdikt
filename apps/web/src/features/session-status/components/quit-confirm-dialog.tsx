import type { QuitSubject } from "@repo/sdk/electron-bridge";
import { useEffect, useRef, useState } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { StatusGlyph } from "~/components/status-glyph";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { useConfirmDialog } from "~/hooks/use-confirm";
import { formatCount } from "~/lib/number-format";

const LISTED = 5;

const PLURAL = new Intl.PluralRules("en");

const WORDING: Record<
  QuitSubject,
  { name: string; ask: string; doing: string; confirm: string }
> = {
  app: {
    name: "Quit Verdikt",
    ask: "Quit",
    doing: "Quitting",
    confirm: "Quit",
  },
  window: {
    name: "Close the window",
    ask: "Close the window",
    doing: "Closing the window",
    confirm: "Close window",
  },
};

export type WorkingSession = {
  id: string;
  title: string;
  taskTitle: string;
};

type QuitConfirmDialogProps = {
  subject: QuitSubject;
  sessions: readonly WorkingSession[];
  onShown: () => void;
  onKeep: () => void;
  onQuit: () => void;
};

function titleOf(ask: string, count: number): string {
  return PLURAL.select(count) === "one"
    ? `${ask} while ${formatCount(count)} agent is working?`
    : `${ask} while ${formatCount(count)} agents are working?`;
}

export function QuitConfirmDialog({
  subject,
  sessions,
  onShown,
  onKeep,
  onQuit,
}: QuitConfirmDialogProps) {
  const keep = useRef<HTMLButtonElement>(null);
  const wording = WORDING[subject];
  const [focused] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  useConfirmDialog(onQuit, true);
  useEffect(() => {
    onShown();
  }, [onShown]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onKeep();
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={keep}
        returnFocusTo={focused}
        aria-label={wording.name}
        aria-labelledby={undefined}
        className="sm:max-w-115"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            {titleOf(wording.ask, sessions.length)}
          </DialogTitle>
          <DialogDescription scale="dialog">
            {wording.doing} stops them in the middle of their turn. Their
            conversations are kept, and each session resumes where it was when
            you reopen it.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ul
            aria-label="Working sessions"
            className="overflow-hidden rounded-lg border"
          >
            {sessions.slice(0, LISTED).map((session) => (
              <li
                key={session.id}
                className="flex h-9 items-center gap-2.5 border-b px-3 text-item last:border-b-0"
              >
                <StatusGlyph status="working" />
                <span className="min-w-0 shrink truncate">{session.title}</span>
                <span className="min-w-0 shrink-3 truncate text-note-muted">
                  {session.taskTitle}
                </span>
              </li>
            ))}
          </ul>
        </DialogBody>
        <DialogFooter>
          <Button ref={keep} variant="ghost" size="sm" onClick={onKeep}>
            Keep working
          </Button>
          <Button variant="outline" size="sm" onClick={onQuit}>
            {wording.confirm}
            <ShortcutHint id="confirm" className="ml-0.5" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

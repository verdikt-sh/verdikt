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
import { useConfirm } from "~/hooks/use-confirm";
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

export type RunningScript = {
  id: string;
  name: string;
  taskTitle: string;
};

type QuitConfirmDialogProps = {
  subject: QuitSubject;
  sessions: readonly WorkingSession[];
  scripts: readonly RunningScript[];
  onShown: () => void;
  onKeep: () => void;
  onQuit: () => void;
};

function countOf(count: number, name: string): string {
  return `${formatCount(count)} ${name}${PLURAL.select(count) === "one" ? "" : "s"}`;
}

function titleOf(
  ask: string,
  { agents, scripts }: { agents: number; scripts: number },
): string {
  const be = PLURAL.select(agents + scripts) === "one" ? "is" : "are";
  if (scripts === 0) {
    return `${ask} while ${countOf(agents, "agent")} ${be} working?`;
  }
  const running = [
    ...(agents === 0 ? [] : [countOf(agents, "agent")]),
    countOf(scripts, "script"),
  ].join(" and ");
  return `${ask} while ${running} ${be} running?`;
}

export function QuitConfirmDialog({
  subject,
  sessions,
  scripts,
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
  useConfirm(onQuit, true);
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
            {titleOf(wording.ask, {
              agents: sessions.length,
              scripts: scripts.length,
            })}
          </DialogTitle>
          <DialogDescription scale="dialog">
            {sessions.length > 0 &&
              `${wording.doing} stops ${scripts.length === 0 ? "them" : "agents"} in the middle of their turn. Their conversations are kept, and each session resumes where it was when you reopen it.`}
            {sessions.length > 0 && scripts.length > 0 && " "}
            {scripts.length > 0 &&
              "Scripts are cut in the middle, and do not resume by themselves."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ul
            aria-label={
              scripts.length === 0
                ? "Working sessions"
                : "Running agents and scripts"
            }
            className="overflow-hidden rounded-lg border"
          >
            {sessions.slice(0, LISTED).map((session) => (
              <RunningRow
                key={session.id}
                name={session.title}
                taskTitle={session.taskTitle}
              />
            ))}
            {scripts.slice(0, LISTED).map((script) => (
              <RunningRow
                key={script.id}
                name={script.name}
                taskTitle={script.taskTitle}
              />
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

function RunningRow({ name, taskTitle }: { name: string; taskTitle: string }) {
  return (
    <li className="flex h-9 items-center gap-2.5 border-b px-3 text-item last:border-b-0">
      <StatusGlyph status="working" />
      <span className="min-w-0 shrink truncate">{name}</span>
      <span className="min-w-0 shrink-3 truncate text-note-muted">
        {taskTitle}
      </span>
    </li>
  );
}

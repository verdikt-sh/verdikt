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
import { formatCounted, type Noun, pluralOf } from "~/lib/format";

const LISTED = 5;

const AGENT: Noun = { one: "agent", other: "agents" };

const SCRIPT: Noun = { one: "script", other: "scripts" };

const BE: Noun = { one: "is", other: "are" };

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
  silent: boolean;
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

function titleOf(
  ask: string,
  {
    agents,
    scripts,
    unsure,
  }: { agents: number; scripts: number; unsure: boolean },
): string {
  const be = pluralOf(agents + scripts, BE);
  if (scripts === 0) {
    return `${ask} while ${formatCounted(agents, AGENT)} ${unsure ? "may be" : be} working?`;
  }
  const running = [
    ...(agents === 0 ? [] : [formatCounted(agents, AGENT)]),
    formatCounted(scripts, SCRIPT),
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
            {titleOf(wording.ask, {
              agents: sessions.length,
              scripts: scripts.length,
              unsure: sessions.some(({ silent }) => silent),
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
      <span className="max-w-2/3 shrink-0 truncate">{name}</span>
      <span className="min-w-0 truncate text-note-muted">{taskTitle}</span>
    </li>
  );
}

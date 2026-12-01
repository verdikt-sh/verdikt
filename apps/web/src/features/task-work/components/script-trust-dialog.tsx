import type { ScriptRun, TrustQuestion } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { FileTerminal, ShieldQuestion } from "lucide-react";
import { useRef } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "~/components/ui/dialog";
import { ScriptLines } from "~/features/task-work/components/script-lines";
import { useConfirm } from "~/hooks/use-confirm";
import { formatChange, formatCount } from "~/lib/format";
import { scriptFileName } from "~/lib/script-file";

type ScriptTrustDialogProps = {
  run: ScriptRun;
  question: TrustQuestion;
  onTrust: () => void;
  onDecline: () => void;
};

const DESCRIPTIONS = {
  first:
    "Verdikt has never run a script of this repository. It runs on this device, with your rights, in the task's worktree.",
  new: "Verdikt has never run this script. It runs on this device, with your rights, in the task's worktree.",
  changed:
    "Read what changed before it runs again. It runs on this device, with your rights, in the task's worktree.",
} as const satisfies Record<TrustQuestion["kind"], string>;

export function ScriptTrustDialog({
  run,
  question,
  onTrust,
  onDecline,
}: ScriptTrustDialogProps) {
  const dontRun = useRef<HTMLButtonElement>(null);
  const file = scriptFileName(run);
  const changed = question.kind === "changed";
  useConfirm(onTrust, true);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDecline();
      }}
    >
      <DialogContent
        size="script"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          dontRun.current?.focus();
        }}
      >
        <div className="flex shrink-0 gap-3 px-5 py-4">
          <Card
            aria-hidden="true"
            size="list"
            tone="code"
            className="mt-0.5 size-8 shrink-0 items-center justify-center"
          >
            <ShieldQuestion className="size-4 text-muted-foreground" />
          </Card>
          <div className="min-w-0">
            <DialogTitle size="script">
              {changed ? (
                <>
                  <span className="font-mono text-section-title">{file}</span>{" "}
                  changed since you trusted it
                </>
              ) : (
                <>
                  Run{" "}
                  <span className="font-mono text-section-title">{file}</span>{" "}
                  from {run.repoName}?
                </>
              )}
            </DialogTitle>
            <DialogDescription size="script">
              {DESCRIPTIONS[question.kind]}
            </DialogDescription>
          </div>
        </div>
        <Card tone="code" size="list" className="mx-5 min-h-0">
          <div className="flex h-9 shrink-0 items-center gap-2 px-3 text-command">
            <FileTerminal
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="truncate font-mono">
              <span className="text-muted-foreground">{run.repoName}/</span>
              {run.file}
            </span>
            {question.diff === null ? (
              <span className="ml-auto shrink-0 text-detail-muted tabular-nums">
                {formatCount(question.lineCount)}{" "}
                {question.lineCount === 1 ? "line" : "lines"}
              </span>
            ) : (
              <span className="ml-auto shrink-0 text-detail tabular-nums">
                <span className="text-diff-added-foreground">
                  {formatChange(question.diff.added)}
                </span>{" "}
                <span className="text-diff-removed-foreground">
                  {formatChange(-question.diff.removed)}
                </span>
              </span>
            )}
          </div>
          <ScriptLines
            label={file}
            content={question.content}
            diff={question.diff}
          />
        </Card>
        <p className="shrink-0 px-5 pt-3 text-note-muted">
          {changed
            ? "Verdikt asks again each time the script changes."
            : "Verdikt asks once per script, and again with the diff as soon as it changes."}{" "}
          <Link
            to="/settings/scripts"
            className="whitespace-nowrap text-foreground underline underline-offset-2"
          >
            Revoke in Settings › Scripts
          </Link>
          .
        </p>
        <div className="mt-4 flex shrink-0 items-center justify-end gap-2 border-t px-5 py-3">
          <Button ref={dontRun} variant="ghost" size="sm" onClick={onDecline}>
            Don't run
          </Button>
          <Button size="sm" onClick={onTrust}>
            Trust and run
            <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

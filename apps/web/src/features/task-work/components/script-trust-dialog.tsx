import type { ScriptRun, TrustQuestion } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { ScriptCardHead } from "~/components/script-card-head";
import { ScriptLines } from "~/components/script-lines";
import {
  type FocusTarget,
  ScriptQuestionDialog,
} from "~/components/script-question-dialog";
import { Card } from "~/components/ui/card";
import { formatCount } from "~/lib/format";
import { scriptFileName } from "~/lib/script-file";

type ScriptTrustDialogProps = {
  run: ScriptRun;
  question: TrustQuestion;
  onTrust: () => void;
  onDecline: () => void;
  onClose?: () => void;
  focusWithoutOpener?: FocusTarget;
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
  onClose,
  focusWithoutOpener,
}: ScriptTrustDialogProps) {
  const file = scriptFileName(run);
  const changed = question.kind === "changed";
  return (
    <ScriptQuestionDialog
      title={
        changed ? (
          <>
            <span className="font-mono text-section-title">{file}</span> changed
            since you trusted it
          </>
        ) : (
          <>
            Run <span className="font-mono text-section-title">{file}</span>{" "}
            from {run.repoName}?
          </>
        )
      }
      description={DESCRIPTIONS[question.kind]}
      safe={{ label: "Don't run", onClick: onDecline }}
      trust={{ label: "Trust and run", onClick: onTrust }}
      onClose={onClose}
      focusWithoutOpener={focusWithoutOpener}
    >
      <Card tone="code" size="list" className="mx-5 min-h-0">
        <ScriptCardHead
          name={
            <>
              <span className="text-muted-foreground">{run.repoName}/</span>
              {run.file}
            </>
          }
          diff={question.diff}
          unchanged={
            <span className="ml-auto shrink-0 text-detail-muted tabular-nums">
              {formatCount(question.lineCount)}{" "}
              {question.lineCount === 1 ? "line" : "lines"}
            </span>
          }
        />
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
    </ScriptQuestionDialog>
  );
}

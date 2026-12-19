import type { StartCheck, StartQuestion } from "@repo/sdk";

import { ScriptCardHead } from "~/components/script-card-head";
import { ScriptLines } from "~/components/script-lines";
import { ScriptQuestionDialog } from "~/components/script-question-dialog";
import { Card } from "~/components/ui/card";
import { formatCount } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

type FlowScriptsTrustDialogProps = {
  check: StartCheck;
  onTrust: () => void;
  onCancel: () => void;
};

const PLACES = {
  organisation: {
    new: "organisation, new",
    changed: "organisation, changed",
  },
  project: { new: "project, new", changed: "project, changed" },
} as const satisfies Record<
  StartQuestion["level"],
  Record<StartQuestion["reason"], string>
>;

function titleOf({ refused, missing, questions }: StartCheck): string {
  if (refused !== null) {
    return MESSAGES["FLOW_START.REFUSED"].text;
  }
  if (missing.length > 0) {
    return missing.length === 1
      ? "This flow requires a command Verdikt cannot find"
      : "This flow requires commands Verdikt cannot find";
  }
  return questions.length === 1
    ? "Run the script of this flow?"
    : `Run the ${formatCount(questions.length)} scripts of this flow?`;
}

function descriptionOf({ refused, missing }: StartCheck): string {
  if (refused !== null) {
    return MESSAGES["FLOW_START.REFUSED"].detail;
  }
  return missing.length > 0
    ? MESSAGES["FLOW_START.MISSING"].detail
    : MESSAGES["FLOW_START.QUESTION"].text;
}

function QuestionCard({ question }: { question: StartQuestion }) {
  return (
    <Card tone="code" size="list" className="max-h-56 min-h-0 shrink-0">
      <ScriptCardHead
        name={question.script}
        place={PLACES[question.level][question.reason]}
        diff={question.diff}
      />
      <ScriptLines
        label={question.script}
        content={question.content}
        diff={question.diff}
      />
    </Card>
  );
}

export function FlowScriptsTrustDialog({
  check,
  onTrust,
  onCancel,
}: FlowScriptsTrustDialogProps) {
  const blocked = check.refused !== null || check.missing.length > 0;
  return (
    <ScriptQuestionDialog
      title={titleOf(check)}
      description={descriptionOf(check)}
      safe={{ label: "Cancel", onClick: onCancel }}
      trust={blocked ? null : { label: "Trust and start", onClick: onTrust }}
    >
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5">
        {check.refused !== null ? (
          <p className="font-mono text-command">{check.refused}</p>
        ) : blocked ? (
          <ul aria-label="Missing commands" className="flex flex-col gap-1">
            {check.missing.map((command) => (
              <li key={command} className="font-mono text-command">
                {command}
              </li>
            ))}
          </ul>
        ) : (
          check.questions.map((question) => (
            <QuestionCard
              key={`${question.root}:${question.script}`}
              question={question}
            />
          ))
        )}
      </div>
    </ScriptQuestionDialog>
  );
}

import type { StartCheck, StartQuestion, StartTool } from "@repo/sdk";
import { useId } from "react";

import { ChangedFilesLine } from "~/components/changed-files-line";
import { ErrorLine } from "~/components/error-line";
import { FlowTrustCards } from "~/components/flow-trust-cards";
import { ScriptCardHead } from "~/components/script-card-head";
import { ScriptLines } from "~/components/script-lines";
import { authorOf, ScriptToTrustCard } from "~/components/script-to-trust-card";
import { Card } from "~/components/ui/card";
import { flowTrustNoteOf } from "~/lib/flow-trust-text";
import { MESSAGES } from "~/lib/messages";
import {
  preparesWorktree,
  toolsAskedOf,
  toolsByThemselvesOf,
} from "~/lib/start-check";
import { LOADS_OUTSIDE, shownApproval } from "~/lib/tool-approval";

const PLACES = {
  organisation: {
    new: "earlier flow, new",
    changed: "earlier flow, changed",
  },
  project: { new: "project, new", changed: "project, changed" },
  personal: { new: "personal, new", changed: "personal, changed" },
} as const satisfies Record<
  StartQuestion["level"],
  Record<StartQuestion["reason"], string>
>;

function placeOf(question: StartQuestion): string {
  const place = PLACES[question.level][question.reason];
  return preparesWorktree(question)
    ? `${place} · prepares the worktree`
    : place;
}

function QuestionCard({ question }: { question: StartQuestion }) {
  return (
    <Card tone="code" size="list" className="max-h-56 min-h-0 shrink-0">
      <ScriptCardHead
        name={question.script}
        place={placeOf(question)}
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

function Questions({ questions }: { questions: readonly StartQuestion[] }) {
  return questions.map((question) => (
    <QuestionCard
      key={`${question.root}:${question.script}:${question.fingerprint}`}
      question={question}
    />
  ));
}

function ToolCards({ tools }: { tools: readonly StartTool[] }) {
  return tools.map((tool) => (
    <div key={tool.script} className="shrink-0">
      <ChangedFilesLine script={tool.script} diff={tool.diff} />
      <ScriptToTrustCard
        script={tool.script}
        trust={tool.reason}
        content={shownApproval(tool.content)}
        diff={tool.diff}
        end={authorOf(tool)}
      />
      {tool.loadsOutside && (
        <p className="mt-2 text-note-muted">{LOADS_OUTSIDE}</p>
      )}
    </div>
  ));
}

export function StartAsks({
  check,
  changedMeanwhile,
}: {
  check: StartCheck;
  changedMeanwhile: boolean;
}) {
  const id = useId();
  const { flowTrusts } = check;
  const alone = toolsByThemselvesOf(check);
  return (
    <>
      {changedMeanwhile && (
        <ErrorLine
          id={id}
          text={MESSAGES["FLOW_START.CHANGED_MEANWHILE"].text}
        />
      )}
      <Questions questions={check.questions} />
      <ToolCards tools={alone} />
      {flowTrusts.length > 0 && (
        <>
          <FlowTrustCards trusts={flowTrusts} />
          <ToolCards
            tools={toolsAskedOf(check).filter((tool) => !alone.includes(tool))}
          />
          <p className="text-note-muted">{flowTrustNoteOf(flowTrusts)}</p>
        </>
      )}
    </>
  );
}

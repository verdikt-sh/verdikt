import type {
  ChoiceSuspension,
  FlowRun,
  FlowRunStep,
  RecordedAnswer,
  TaskRun,
} from "@repo/sdk";
import { BellOff, CheckCheck, ListChecks } from "lucide-react";
import { useState } from "react";

import { useAnswerStep } from "~/api/flow.mutations";
import { useTaskRuns } from "~/api/flow.queries";
import { useVariantStep } from "~/api/variant.queries";
import { StopRunDialog } from "~/components/app-shell/stop-run-dialog";
import { Button } from "~/components/ui/button";
import { RadioGroup } from "~/components/ui/radio-group";
import { ChoiceVariantBox } from "~/features/task-work/components/choice-variant-box";
import { DocumentButtons } from "~/features/task-work/components/document-buttons";
import { StepCard } from "~/features/task-work/components/step-card";
import { answeredBy } from "~/features/task-work/lib/answered";
import { formatDayTime } from "~/lib/date-format";
import { runStepTitleOf } from "~/lib/flow-step";
import { variantsOfChoice } from "~/lib/left-variants";
import { messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { flowRunSuffix } from "~/lib/run-title";
import { variantColoursOf } from "~/lib/variant-colour";
import { stepOfVariants } from "~/lib/variant-step";

const JUDGED_DOCUMENTS = 12;

const DEFAULT_QUESTION = "Which one goes on?";

function budgetReachedOf(
  runs: readonly TaskRun[],
  run: Pick<FlowRun, "runId" | "seq" | "steps" | "stepIndex">,
): ReadonlySet<string> {
  const step = run.steps[run.stepIndex];
  const offered =
    step?.kind === "choose"
      ? variantsOfChoice(runs, { ...run, stepId: step.variants })
      : [];
  return new Set(
    offered.filter((one) => one.budgetReached).map(({ label }) => label),
  );
}

function keepingNoteOf(next: FlowRunStep | null): string {
  const applies = "Keeping one applies its changes to the worktree";
  return next === null
    ? `${applies}.`
    : `${applies}, then ${runStepTitleOf(next)} starts with the winner and this ranking.`;
}

export function ChoiceCard({
  taskId,
  run,
  choice,
}: {
  taskId: string;
  run: FlowRun;
  choice: ChoiceSuspension;
}) {
  const variantStep = stepOfVariants(choice.variants);
  const read = useVariantStep(
    variantStep === null ? null : { taskId, step: variantStep },
  );
  const runs = useTaskRuns([taskId]);
  const reached = budgetReachedOf(runs, run);
  const [picked, setPicked] = useState<string | null>(choice.suggested);
  const [stopping, setStopping] = useState(false);
  const answer = useAnswerStep();
  const documents = read.data?.documents ?? [];
  const colours = variantColoursOf(choice.variants);
  const step = run.steps[run.stepIndex];
  const stepId = step?.kind === "choose" ? step.id : "";
  const place = `Step ${stepId} of /${run.flowName}`;
  const ofRun = flowRunSuffix(runs, run.runId);
  const keep = (label: string): void => {
    answer.mutate(
      { runId: run.runId, seq: run.seq, answer: label, fields: {} },
      {
        onSuccess: ({ handled }) => {
          if (!handled) {
            notifyFailure(null, "FLOW.STEP_NOT_ANSWERED");
          }
        },
        onError: (error) => {
          notifyFailure(error, "FLOW.STEP_NOT_ANSWERED");
        },
      },
    );
  };
  return (
    <>
      <StepCard
        label="Choose a variant"
        icon={ListChecks}
        title={choice.question ?? DEFAULT_QUESTION}
        description={ofRun === null ? place : `${place}, ${ofRun}`}
        notify={<NotifyLine choice={choice} />}
        buttons={
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setStopping(true);
              }}
            >
              End the run
            </Button>
            <Button
              size="sm"
              disabled={picked === null || answer.isPending}
              aria-busy={answer.isPending ? true : undefined}
              onClick={() => {
                if (picked !== null) {
                  keep(picked);
                }
              }}
            >
              {picked === null ? "Keep" : `Keep ${picked}`}
            </Button>
          </>
        }
      >
        <RadioGroup
          aria-label="Variants"
          value={picked ?? ""}
          onValueChange={setPicked}
          className="grid-cols-1"
        >
          {choice.variants.map((variant, index) => (
            <ChoiceVariantBox
              key={variant.label}
              variant={variant}
              read={read}
              look={{
                colour: colours[index] ?? null,
                suggested: variant.label === choice.suggested,
                budgetReached: reached.has(variant.label),
              }}
            />
          ))}
        </RadioGroup>
        {choice.variantStep ? (
          <p className="text-muted-foreground">
            {keepingNoteOf(run.steps[run.stepIndex + 1] ?? null)}
          </p>
        ) : null}
        {documents.length > 0 ? (
          <div
            role="group"
            aria-label="Documents written since"
            className="flex flex-wrap gap-1.5"
          >
            <DocumentButtons
              documents={documents.map(({ name, path }) => ({
                path,
                label: name,
              }))}
              atMost={JUDGED_DOCUMENTS}
            />
          </div>
        ) : null}
        {choice.reasons.length > 0 ? (
          <ul aria-label="Why" className="text-muted-foreground">
            {choice.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        ) : null}
      </StepCard>
      {stopping ? (
        <StopRunDialog
          taskId={taskId}
          flow={run}
          onClose={() => {
            setStopping(false);
          }}
        />
      ) : null}
    </>
  );
}

export function NotifyLine({
  choice,
}: {
  choice: Pick<ChoiceSuspension, "notify">;
}) {
  if (choice.notify === null) {
    return null;
  }
  return choice.notify.failed ? (
    <span className="flex items-center gap-1.5 text-destructive">
      <BellOff aria-hidden="true" className="size-3.5" />
      {
        messageOf("FLOW_STEP.NOTIFY_FAILED", { script: choice.notify.script })
          .text
      }
    </span>
  ) : (
    <span className="text-muted-foreground">
      {`Also asked through ${choice.notify.script}: the first answer wins.`}
    </span>
  );
}

export function AnsweredLine({ answer }: { answer: RecordedAnswer }) {
  return (
    <p
      aria-label="Answered"
      className="flex shrink-0 flex-wrap items-center gap-x-1.5 border-b px-4 py-1.5 text-muted-foreground"
    >
      <CheckCheck aria-hidden="true" className="size-3.5 text-success" />
      <span className="text-foreground">
        {answer.choice === "rejected" ? "Rejected" : "Approved"}
      </span>
      <span>{answeredBy(answer)}</span>
      <time dateTime={answer.at}>{formatDayTime(Date.parse(answer.at))}</time>
      {answer.note === null ? null : (
        <span className="text-foreground">{`“${answer.note}”`}</span>
      )}
    </p>
  );
}

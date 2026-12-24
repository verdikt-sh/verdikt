import type {
  ChoiceSuspension,
  FlowRun,
  FlowRunStep,
  RecordedAnswer,
  TaskRun,
} from "@repo/sdk";
import type { VariantChanges } from "@repo/sdk/variant";
import { BellOff, CheckCheck, FileDiff, ListChecks } from "lucide-react";
import { useState } from "react";

import { useAnswerStep } from "~/api/flow.mutations";
import { useTaskRuns } from "~/api/flow.queries";
import { useVariantChanges } from "~/api/variant.queries";
import { ChangeCounts } from "~/components/change-counts";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { Progress } from "~/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { VariantDot } from "~/components/variant-dot";
import { StopRunDialog } from "~/features/task-work/components/stop-run-dialog";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { agentLabel } from "~/lib/agent";
import { formatDayTime } from "~/lib/date-format";
import { STEP } from "~/lib/flow-node";
import { runStepTitleOf, STEP_KINDS } from "~/lib/flow-step";
import {
  formatCount,
  formatCounted,
  formatDuration,
  formatScore,
  type Noun,
} from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { failureClass, statusLook } from "~/lib/run-status";
import { type VariantColour, variantColoursOf } from "~/lib/variant-colour";

const DEFAULT_QUESTION = "Which one goes on?";

const SUMMARY_FILES = 3;

const RULED_OUT = {
  failed: "FLOW_STEP.VARIANT_FAILED",
  skipped: "FLOW_STEP.VARIANT_SKIPPED",
} as const satisfies Record<
  NonNullable<ChoiceSuspension["variants"][number]["ruledOut"]>,
  string
>;

const FILE: Noun = { one: "file", other: "files" };

const ANSWERERS: Record<RecordedAnswer["kind"], string> = {
  person: "you, in the app",
  step: "a judge step",
  script: "a notify script",
};

function answeredOf(
  answer: RecordedAnswer,
  asked: FlowRunStep["kind"] | null,
): string {
  if (answer.choice === null) {
    return "Answered";
  }
  if (asked === "choose") {
    return `Kept ${answer.choice}`;
  }
  if (asked === "ask") {
    return `Answered ${answer.choice}`;
  }
  return answer.choice === "rejected" ? "Rejected" : "Approved";
}

function playedOf(
  variant: ChoiceSuspension["variants"][number],
  budgetReached: boolean,
): string {
  const duration =
    variant.durationMs === null ? null : formatDuration(variant.durationMs);
  return [
    variant.flow === null
      ? STEP_KINDS[variant.kind]
      : messageOf("FLOW_STEP.SUB_FLOW", { flow: variant.flow }).text,
    variant.stepCount === null ? null : formatCounted(variant.stepCount, STEP),
    variant.agent === null ? null : agentLabel(variant.agent),
    budgetReached ? messageOf("FLOW_STEP.BUDGET_REACHED").text : duration,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

function filesLineOf(changes: VariantChanges): string | null {
  const paths = changes.files.map((file) => file.path);
  if (paths.length === 0) return null;
  const shown = paths.slice(0, SUMMARY_FILES).join(", ");
  const more = paths.length - SUMMARY_FILES;
  return more > 0 ? `${shown} and ${formatCount(more)} more` : shown;
}

function budgetReachedOf(
  runs: readonly TaskRun[],
  run: Pick<FlowRun, "runId" | "seq">,
): ReadonlySet<string> {
  const step = runs
    .find((candidate) => candidate.runId === run.runId)
    ?.steps.findLast(
      (candidate) => candidate.seq < run.seq && candidate.variants !== null,
    );
  return new Set(
    (step?.variants ?? [])
      .filter((variant) => variant.budgetReached)
      .map((variant) => variant.label),
  );
}

function keepingNoteOf(next: FlowRunStep | null): string {
  const applies = "Keeping one applies its changes to the worktree";
  return next === null
    ? `${applies}.`
    : `${applies}, then ${runStepTitleOf(next)} starts with the winner and this ranking.`;
}

function filledOf(score: number): number {
  return Math.round(Math.min(Math.max(score, 0), 1) * 100);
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
  const reached = budgetReachedOf(useTaskRuns([taskId]), run);
  const [picked, setPicked] = useState<string | null>(choice.suggested);
  const [stopping, setStopping] = useState(false);
  const answer = useAnswerStep();
  const colours = variantColoursOf(choice.variants);
  const step = run.steps[run.stepIndex];
  const stepId = step?.kind === "choose" ? step.id : "";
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
    <div className="flex shrink-0 justify-center border-b px-4 py-6">
      <Card
        role="group"
        aria-label="Choose a variant"
        lift="raised"
        className="w-full max-w-xl"
      >
        <CardHeader>
          <CardTitle>
            <span className="flex items-center gap-2">
              <ListChecks aria-hidden="true" className="size-4 text-warning" />
              {choice.question ?? DEFAULT_QUESTION}
            </span>
          </CardTitle>
          <CardDescription>
            {`Step ${stepId} of /${run.flowName}, run ${formatCount(run.round + 1)}`}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <RadioGroup
            aria-label="Variants"
            value={picked ?? ""}
            onValueChange={setPicked}
          >
            {choice.variants.map((variant, index) => (
              <VariantRow
                key={variant.label}
                taskId={taskId}
                variant={variant}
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
          {choice.reasons.length > 0 ? (
            <ul aria-label="Why" className="text-muted-foreground">
              {choice.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : null}
        </CardContent>
        <CardFooter className="flex flex-wrap items-center gap-2">
          <NotifyLine choice={choice} />
          <div className="ml-auto flex items-center gap-1.5">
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
          </div>
        </CardFooter>
      </Card>
      {stopping ? (
        <StopRunDialog
          taskId={taskId}
          flow={run}
          onClose={() => {
            setStopping(false);
          }}
        />
      ) : null}
    </div>
  );
}

function Changed({ changes }: { changes: VariantChanges }) {
  return (
    <span className="shrink-0 text-detail-muted tabular-nums">
      <ChangeCounts added={changes.added} removed={changes.removed} />
      {` · ${formatCounted(changes.files.length, FILE)}`}
    </span>
  );
}

function VariantRow({
  taskId,
  variant,
  look,
}: {
  taskId: string;
  variant: ChoiceSuspension["variants"][number];
  look: {
    colour: VariantColour | null;
    suggested: boolean;
    budgetReached: boolean;
  };
}) {
  const show = useShowInReader();
  const { dir } = variant;
  const { colour, suggested, budgetReached } = look;
  const changes = useVariantChanges(
    dir === null ? null : { taskId, dir: `${dir}/` },
  ).data;
  const filesLine =
    variant.why.length > 0 || changes === null ? null : filesLineOf(changes);
  const name =
    variant.rank === null
      ? variant.label
      : `#${formatCount(variant.rank)} ${variant.label}`;
  const id = `variant-${variant.label}`;
  const { ruledOut } = variant;
  return (
    <div className="flex items-start gap-3 rounded-lg border p-3 has-data-[state=checked]:border-ring">
      <RadioGroupItem
        id={id}
        value={variant.label}
        disabled={ruledOut !== null}
        aria-label={variant.label}
        className="mt-0.5"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {colour === null ? null : <VariantDot colour={colour} />}
          <Label htmlFor={id}>{name}</Label>
          <span className="text-muted-foreground">
            {playedOf(variant, budgetReached)}
          </span>
          {ruledOut === null ? null : (
            <span
              className={
                failureClass(statusLook(ruledOut)) ?? "text-muted-foreground"
              }
            >
              {messageOf(RULED_OUT[ruledOut]).text}
            </span>
          )}
          {suggested ? <Badge variant="tag">suggested</Badge> : null}
          {dir === null ? null : (
            <Button
              size="xs"
              variant="ghost-muted"
              aria-label={`Changes of ${variant.label}`}
              onClick={() => {
                show({ path: `${dir}/` });
              }}
            >
              <FileDiff aria-hidden="true" />
              Changes
            </Button>
          )}
          {changes === null && variant.score === null ? null : (
            <span className="ml-auto flex items-center gap-2">
              {changes === null ? null : <Changed changes={changes} />}
              {variant.score === null ? null : (
                <span className="flex w-24 items-center gap-2">
                  <Progress
                    value={filledOf(variant.score)}
                    aria-label={`Score of ${variant.label}`}
                  />
                  <span className="tabular-nums text-muted-foreground">
                    {formatScore(variant.score)}
                  </span>
                </span>
              )}
            </span>
          )}
        </span>
        {variant.why.map((line) => (
          <span key={line} className="text-muted-foreground">
            {line}
          </span>
        ))}
        {filesLine === null ? null : (
          <span className="truncate text-muted-foreground">{filesLine}</span>
        )}
      </span>
    </div>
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

export function AnsweredLine({
  answer,
  asked,
}: {
  answer: RecordedAnswer;
  asked: FlowRunStep["kind"] | null;
}) {
  const who = answer.by ?? ANSWERERS[answer.kind];
  const where = answer.via ?? (answer.kind === "script" ? answer.script : null);
  return (
    <p
      aria-label="Answered"
      className="flex shrink-0 flex-wrap items-center gap-x-1.5 border-b px-4 py-1.5 text-muted-foreground"
    >
      <CheckCheck aria-hidden="true" className="size-3.5 text-success" />
      <span className="text-foreground">{answeredOf(answer, asked)}</span>
      <span>{`by ${who}`}</span>
      {where === null ? null : <span>{`through ${where}`}</span>}
      <time dateTime={answer.at}>{formatDayTime(Date.parse(answer.at))}</time>
      {answer.note === null ? null : (
        <span className="text-foreground">{`“${answer.note}”`}</span>
      )}
    </p>
  );
}

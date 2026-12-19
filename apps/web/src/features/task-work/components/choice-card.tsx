import type {
  ChoiceSuspension,
  FlowRun,
  FlowRunStep,
  RecordedAnswer,
} from "@repo/sdk";
import { BellOff, CheckCheck, ListChecks } from "lucide-react";
import { useState } from "react";

import { useAnswerStep } from "~/api/flow.mutations";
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
import { StopRunDialog } from "~/features/task-work/components/stop-run-dialog";
import { formatDayTime } from "~/lib/date-format";
import { STEP_KINDS } from "~/lib/flow-step";
import { formatCount, formatDuration, formatScore } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

const DEFAULT_QUESTION = "Which one goes on?";

const MINUTE_MS = 60_000;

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

function playedOf(variant: ChoiceSuspension["variants"][number]): string {
  const kind = STEP_KINDS[variant.kind];
  return variant.minutes === null
    ? kind
    : `${kind} · ${formatDuration(variant.minutes * MINUTE_MS)}`;
}

function filledOf(score: number): number {
  return Math.round(Math.min(Math.max(score, 0), 1) * 100);
}

export function ChoiceCard({
  run,
  choice,
}: {
  run: FlowRun;
  choice: ChoiceSuspension;
}) {
  const [picked, setPicked] = useState<string | null>(choice.suggested);
  const [stopping, setStopping] = useState(false);
  const answer = useAnswerStep();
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
            {choice.variants.map((variant) => (
              <VariantRow
                key={variant.label}
                variant={variant}
                suggested={variant.label === choice.suggested}
              />
            ))}
          </RadioGroup>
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
          flow={run}
          onClose={() => {
            setStopping(false);
          }}
        />
      ) : null}
    </div>
  );
}

function VariantRow({
  variant,
  suggested,
}: {
  variant: ChoiceSuspension["variants"][number];
  suggested: boolean;
}) {
  const name =
    variant.rank === null
      ? variant.label
      : `#${formatCount(variant.rank)} ${variant.label}`;
  const id = `variant-${variant.label}`;
  return (
    <div className="flex items-start gap-3 rounded-lg border p-3 has-data-[state=checked]:border-ring">
      <RadioGroupItem
        id={id}
        value={variant.label}
        aria-label={variant.label}
        className="mt-0.5"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-2">
          <Label htmlFor={id}>{name}</Label>
          <span className="text-muted-foreground">{playedOf(variant)}</span>
          {suggested ? <Badge variant="tag">suggested</Badge> : null}
          {variant.score === null ? null : (
            <span className="ml-auto flex w-32 items-center gap-2">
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
        {variant.why.map((line) => (
          <span key={line} className="text-muted-foreground">
            {line}
          </span>
        ))}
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

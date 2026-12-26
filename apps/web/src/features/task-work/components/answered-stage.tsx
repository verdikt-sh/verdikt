import type { FlowRun, FlowRunStep, Session } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { ChevronRight, CircleCheck, CircleDot } from "lucide-react";
import type { ReactNode } from "react";

import { useTaskRuns } from "~/api/flow.queries";
import { Card } from "~/components/ui/card";
import { Stage } from "~/components/ui/stage";
import { VariantDot } from "~/components/variant-dot";
import { answeredBy } from "~/features/task-work/lib/answered";
import { formatDayTime } from "~/lib/date-format";
import { variantsPickedFrom } from "~/lib/left-variants";
import { stepLink } from "~/lib/step-link";
import { variantMarkOf } from "~/lib/step-variants";
import { variantColourOf } from "~/lib/variant-colour";

type Answer = NonNullable<FlowRun["answer"]>;

type AskedStep = Extract<FlowRunStep, { kind: "ask" | "choose" }>;

type AnsweredStageProps = {
  taskId: string;
  sessions: readonly Session[];
  run: Pick<FlowRun, "runId" | "seq">;
  step: AskedStep;
  answer: Answer;
};

const VARIANT = "flex h-11 items-center gap-2.5 px-4 text-prompt";

function titleOf(step: AskedStep, { choice }: Answer): string {
  if (choice === null) return "Answered";
  if (step.kind === "ask") return `Answered ${choice}`;
  return step.status === "success" ? `Kept ${choice}` : `Picked ${choice}`;
}

function PickedVariants({
  taskId,
  sessions,
  run,
  stepId,
}: Omit<AnsweredStageProps, "step" | "answer"> & { stepId: string }) {
  const variants = variantsPickedFrom(useTaskRuns([taskId]), {
    ...run,
    stepId,
    sessions,
  });
  if (variants.length === 0) return null;
  return (
    <Card size="list" className="mt-7">
      <ul aria-label="Variants" className="divide-y">
        {variants.map(({ variant, target }) => {
          const line: ReactNode = (
            <>
              <VariantDot colour={variantColourOf(variant.rank)} />
              <span className="min-w-0 flex-1 truncate">{variant.label}</span>
              <span className="shrink-0 text-detail-muted">
                {variantMarkOf(variant)}
              </span>
            </>
          );
          return (
            <li key={variant.rank}>
              {target === null ? (
                <span className={VARIANT}>{line}</span>
              ) : (
                <Link
                  {...stepLink(taskId, target)}
                  className={`${VARIANT} hover:bg-accent/50`}
                >
                  {line}
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function AnsweredStage({
  taskId,
  sessions,
  run,
  step,
  answer,
}: AnsweredStageProps) {
  const over = step.status === "success";
  const Icon = over ? CircleCheck : CircleDot;
  return (
    <section aria-label="Step" className="flex min-h-0 flex-1 flex-col">
      <Stage contentClassName="mx-auto max-w-md">
        <div className="px-8">
          <div className="flex flex-col items-center gap-2 text-center">
            <Icon
              aria-hidden="true"
              strokeWidth={1.5}
              className={
                over ? "size-8 text-success" : "size-8 text-muted-foreground"
              }
            />
            <div
              role="heading"
              aria-level={2}
              className="text-stage-title wrap-anywhere"
            >
              {titleOf(step, answer)}
            </div>
            <p className="text-stage-intro-muted">
              {`${answeredBy(answer)} · `}
              <time dateTime={answer.at}>
                {formatDayTime(Date.parse(answer.at))}
              </time>
            </p>
            {answer.note === null ? null : (
              <p className="text-prompt wrap-anywhere">{`“${answer.note}”`}</p>
            )}
          </div>
          {step.kind === "choose" ? (
            <PickedVariants
              taskId={taskId}
              sessions={sessions}
              run={run}
              stepId={step.variants}
            />
          ) : null}
        </div>
      </Stage>
    </section>
  );
}

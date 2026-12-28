import type {
  Amount,
  StepWithRuns,
  StepsOfRun,
  StepTarget,
  SubFlowRun,
  TaskCost,
  TaskRunStep,
} from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { Lock, SquareTerminal } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { useAgentNames } from "~/api/agent.queries";
import { OutputChips } from "~/components/app-shell/output-chips";
import { RowAmount } from "~/components/row-amount";
import { RunGlyph } from "~/components/run-glyph";
import { Badge } from "~/components/ui/badge";
import { VariantDot } from "~/components/variant-dot";
import { formatAge } from "~/lib/age";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";
import { messageText } from "~/lib/message-text";
import { openedRunOf } from "~/lib/opened-run";
import { type OutputChipEntry, stepOutputsOf } from "~/lib/output-chips";
import { failureClass, statusLook } from "~/lib/run-status";
import { attemptLink, stepLink } from "~/lib/step-link";
import {
  failureOf,
  stepLabel,
  subFlowAt,
  type StepRunLine,
  type StepLine,
} from "~/lib/step-runs";
import type { VariantLine } from "~/lib/step-variants";
import { attemptAmount, lineAmounts, summedAmount } from "~/lib/task-amount";

type StepRunListProps = {
  taskId: string;
  runId: string;
  runSteps: readonly TaskRunStep[];
  steps: StepsOfRun;
  lines: readonly StepLine[];
  current: number | null;
  now: Date;
  cost: TaskCost | null;
};

const VARIANT_ROW = "flex h-9 items-center gap-3 border-t pr-3 pl-9 text-item";

type RunRow = Pick<
  StepRunLine,
  "label" | "note" | "look" | "target" | "attempt"
> & {
  live: boolean;
  at: string | null;
  amount: Amount | null;
};

const INDENT = {
  run: { row: "pl-9", label: "w-40" },
  sub: { row: "pl-14", label: "w-36" },
} as const;

function FailureLine({
  failure,
  indent = "run",
}: {
  failure: string | null;
  indent?: keyof typeof INDENT;
}) {
  return failure === null ? null : (
    <p
      className={cn(
        "py-1.5 pr-3 text-detail text-destructive",
        INDENT[indent].row,
      )}
    >
      {failure}
    </p>
  );
}

function ageText(
  { live, at }: { live: boolean; at: string | null },
  now: Date,
): string {
  if (live) return "now";
  return at === null ? "" : formatAge(new Date(at), now);
}

function KindIcon({ kind }: { kind: StepLine["kind"] }) {
  const Icon = kind === "log" ? Lock : SquareTerminal;
  return (
    <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
      <Icon aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{kind === "log" ? "Log" : "Session"}</span>
    </span>
  );
}

function StepRunRow({
  taskId,
  row,
  now,
  indent,
}: {
  taskId: string;
  row: RunRow;
  now: Date;
  indent: keyof typeof INDENT;
}) {
  const className = cn(
    "flex h-9 items-center gap-3 border-t pr-3 text-item",
    INDENT[indent].row,
  );
  const content = (
    <>
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        <RunGlyph look={row.look} />
      </span>
      <span className={cn("shrink-0 truncate font-mono", INDENT[indent].label)}>
        {row.label}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-detail-muted",
          failureClass(row.look),
        )}
      >
        {row.note}
      </span>
      <RowAmount amount={row.amount} />
      <span className="shrink-0 text-detail-muted tabular-nums">
        {ageText(row, now)}
      </span>
    </>
  );
  return row.target === null ? (
    <div className={className}>{content}</div>
  ) : (
    <Link
      {...attemptLink(taskId, { target: row.target, attempt: row.attempt })}
      className={cn(className, "hover:bg-accent/50")}
    >
      {content}
    </Link>
  );
}

function VariantRunRow({
  taskId,
  variant,
  amount,
  now,
}: {
  taskId: string;
  variant: VariantLine;
  amount: Amount | null;
  now: Date;
}) {
  const content = (
    <>
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {variant.look !== null && <RunGlyph look={variant.look} />}
        {variant.colour !== null && <VariantDot colour={variant.colour} />}
      </span>
      <span className="w-40 shrink-0 truncate font-mono">{variant.label}</span>
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-detail-muted",
          variant.look !== null && failureClass(variant.look),
        )}
      >
        {variant.note}
      </span>
      <RowAmount amount={amount} />
      <span className="shrink-0 text-detail-muted tabular-nums">
        {ageText(variant, now)}
      </span>
    </>
  );
  if (variant.target === null)
    return <div className={VARIANT_ROW}>{content}</div>;
  return (
    <Link
      {...stepLink(taskId, variant.target)}
      className={cn(VARIANT_ROW, "hover:bg-accent/50")}
    >
      {content}
    </Link>
  );
}

function SubSteps({
  taskId,
  stepId,
  sub,
  cost,
  now,
}: {
  taskId: string;
  stepId: string;
  sub: SubFlowRun | null;
  cost: TaskCost | null;
  now: Date;
}) {
  if (sub === null) return null;
  return (
    <ul aria-label={`Sub-steps of ${stepId}`}>
      {sub.steps.map((step) => (
        <li key={step.seq}>
          <StepRunRow
            taskId={taskId}
            row={{
              label: stepLabel(step.stepId, step),
              note: statusLook(step.status).label,
              look: statusLook(step.status),
              target: step.target,
              attempt: null,
              live: false,
              at: null,
              amount: attemptAmount(cost, {
                runId: sub.runId,
                seq: step.seq,
                attempt: null,
                earlier: [],
              }),
            }}
            now={now}
            indent="sub"
          />
          <FailureLine failure={failureOf(step)} indent="sub" />
        </li>
      ))}
    </ul>
  );
}

function StepHead({
  taskId,
  target,
  current,
  children,
}: {
  taskId: string;
  target: StepTarget | null;
  current: boolean;
  children: ReactNode;
}) {
  const className =
    "flex h-10 items-center gap-3 px-3 text-item data-current:bg-muted";
  return target === null ? (
    <div data-current={current || undefined} className={className}>
      {children}
    </div>
  ) : (
    <Link
      {...stepLink(taskId, target)}
      data-current={current || undefined}
      className={cn(className, "hover:bg-accent/50")}
    >
      {children}
    </Link>
  );
}

function StepRow({
  taskId,
  runId,
  step,
  line,
  current,
  now,
  cost,
  subOf,
}: {
  taskId: string;
  runId: string;
  step: StepWithRuns | undefined;
  line: StepLine;
  current: boolean;
  now: Date;
  cost: TaskCost | null;
  subOf: (seq: number) => SubFlowRun | null;
}) {
  const agentNameOf = useAgentNames();
  const subs = line.stepRuns.map(({ seq }) => subOf(seq));
  const flowName = subs.find((sub) => sub !== null)?.flowName ?? null;
  const amounts = lineAmounts(cost, { runId, stepRuns: line.stepRuns });
  return (
    <li data-step={line.id} className="border-t first:border-t-0">
      <StepHead
        taskId={taskId}
        target={step === undefined ? null : openedRunOf(step)}
        current={current}
      >
        <span className="w-4 shrink-0 text-right text-detail-muted tabular-nums">
          {formatCount(line.index + 1)}
        </span>
        <KindIcon kind={line.kind} />
        <span className="max-w-64 min-w-20 shrink-9999 truncate font-mono">
          {line.name}
        </span>
        <span className="flex min-w-14 flex-auto items-center gap-1.5 text-detail-muted">
          <RunGlyph look={line.look} />
          <span className="truncate">
            <span className={cn(failureClass(line.look))}>{line.state}</span>
            {line.note === null ? null : ` · ${line.note}`}
          </span>
        </span>
        {step !== undefined && step.agent !== null && (
          <Badge variant="tag" className="hidden @md:inline-flex">
            {agentNameOf(step.agent)}
          </Badge>
        )}
        {flowName !== null && (
          <Badge
            variant="tag"
            className="hidden min-w-0 shrink @lg:inline-flex"
          >
            <span className="truncate">
              {messageText("FLOW_STEP.SUB_FLOW", { flow: flowName })}
            </span>
          </Badge>
        )}
        {line.pill !== null && (
          <Badge
            variant="outline"
            className={line.listsRuns ? "hidden @md:inline-flex" : undefined}
          >
            {line.pill}
          </Badge>
        )}
        <RowAmount amount={summedAmount(amounts)} />
        <span className="w-12 shrink-0 text-right text-detail-muted tabular-nums">
          {ageText(line, now)}
        </span>
      </StepHead>
      {line.listsRuns
        ? line.stepRuns.map((stepRun, index) => (
            <Fragment key={stepRun.key}>
              <StepRunRow
                taskId={taskId}
                row={{ ...stepRun, amount: amounts[index] ?? null }}
                now={now}
                indent="run"
              />
              <SubSteps
                taskId={taskId}
                stepId={stepRun.label}
                sub={stepRun.attempt === null ? subOf(stepRun.seq) : null}
                cost={cost}
                now={now}
              />
            </Fragment>
          ))
        : line.stepRuns.map((stepRun) => (
            <SubSteps
              key={stepRun.key}
              taskId={taskId}
              stepId={line.id}
              sub={subOf(stepRun.seq)}
              cost={cost}
              now={now}
            />
          ))}
      {line.variants?.map((variant) => (
        <Fragment key={variant.rank}>
          <VariantRunRow
            taskId={taskId}
            variant={variant}
            amount={
              variant.seq === null
                ? null
                : attemptAmount(cost, {
                    runId,
                    seq: variant.seq,
                    attempt: null,
                    earlier: [],
                  })
            }
            now={now}
          />
          <FailureLine failure={variant.failure} />
        </Fragment>
      ))}
      <FailureLine failure={line.keepFailure} />
      {step !== undefined && (
        <StepOutputsRow
          id={line.id}
          entries={stepOutputsOf({ runId, step, stepIndex: line.index })}
        />
      )}
    </li>
  );
}

function StepOutputsRow({
  id,
  entries,
}: {
  id: string;
  entries: readonly OutputChipEntry[];
}) {
  if (entries.length === 0) return null;
  return (
    <div className="flex items-center gap-3 border-t py-2 pr-3 pl-14">
      <span
        aria-hidden="true"
        className="w-36 shrink-0 font-mono text-detail-muted"
      >
        outputs
      </span>
      <OutputChips
        entries={entries}
        limit={Infinity}
        label={`Outputs of ${id}`}
        className="min-w-0 flex-1"
      />
    </div>
  );
}

export function StepRunList({
  taskId,
  runId,
  runSteps,
  steps,
  lines,
  current,
  now,
  cost,
}: StepRunListProps) {
  const subOf = (seq: number): SubFlowRun | null => subFlowAt(runSteps, seq);
  return (
    <ol aria-label="Steps" className="@container border-t">
      {lines.map((line) => (
        <StepRow
          key={line.id}
          taskId={taskId}
          runId={runId}
          step={steps.steps[line.index]}
          line={line}
          current={line.index === current}
          now={now}
          cost={cost}
          subOf={subOf}
        />
      ))}
    </ol>
  );
}

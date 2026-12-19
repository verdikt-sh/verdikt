import type { StepWithRuns, StepsOfRun } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { Lock, SquareTerminal } from "lucide-react";

import { OutputChips } from "~/components/app-shell/output-chips";
import { StatusGlyph } from "~/components/status-glyph";
import { Badge } from "~/components/ui/badge";
import { formatAge } from "~/lib/age";
import { formatCount } from "~/lib/format";
import { type OutputChipEntry, stepOutputsOf } from "~/lib/output-chips";
import { statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import type { StepRunLine, StepLine } from "~/lib/step-runs";

type StepRunListProps = {
  taskId: string;
  runId: string;
  steps: StepsOfRun;
  lines: readonly StepLine[];
  current: number | null;
  now: Date;
};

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
  stepRun,
  now,
}: {
  taskId: string;
  stepRun: StepRunLine;
  now: Date;
}) {
  return (
    <Link
      {...stepLink(taskId, stepRun.target)}
      className="flex h-9 items-center gap-3 border-t pr-3 pl-9 text-item hover:bg-accent/50"
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        <StatusGlyph status={statusLook(stepRun.status).glyph} />
      </span>
      <span className="w-40 shrink-0 truncate font-mono">{stepRun.label}</span>
      <span className="min-w-0 flex-1 truncate text-detail-muted">
        {stepRun.note}
      </span>
      <span className="shrink-0 text-detail-muted tabular-nums">
        {ageText(stepRun, now)}
      </span>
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
}: {
  taskId: string;
  runId: string;
  step: StepWithRuns | undefined;
  line: StepLine;
  current: boolean;
  now: Date;
}) {
  return (
    <li data-step={line.id} className="border-t first:border-t-0">
      <div
        data-current={current || undefined}
        className="flex h-10 items-center gap-3 px-3 text-item data-current:bg-muted"
      >
        <span className="w-4 shrink-0 text-right text-detail-muted tabular-nums">
          {formatCount(line.index + 1)}
        </span>
        <KindIcon kind={line.kind} />
        <span className="w-36 shrink-0 truncate font-mono">{line.id}</span>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-detail-muted">
          {line.live && <StatusGlyph status="working" />}
          <span className="truncate">
            {[line.state, line.note]
              .filter((part) => part !== null)
              .join(" · ")}
          </span>
        </span>
        {line.pill !== null && <Badge variant="outline">{line.pill}</Badge>}
        <span className="w-12 shrink-0 text-right text-detail-muted tabular-nums">
          {ageText(line, now)}
        </span>
      </div>
      {line.listsRuns &&
        line.stepRuns.map((stepRun) => (
          <StepRunRow
            key={stepRun.seq}
            taskId={taskId}
            stepRun={stepRun}
            now={now}
          />
        ))}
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
  steps,
  lines,
  current,
  now,
}: StepRunListProps) {
  return (
    <ol aria-label="Steps" className="border-t">
      {lines.map((line) => (
        <StepRow
          key={line.id}
          taskId={taskId}
          runId={runId}
          step={steps.steps[line.index]}
          line={line}
          current={line.index === current}
          now={now}
        />
      ))}
    </ol>
  );
}

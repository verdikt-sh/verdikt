import { Link } from "@tanstack/react-router";
import { Lock, SquareTerminal } from "lucide-react";

import { OutputChip } from "~/components/app-shell/output-chips";
import { RunGlyph } from "~/components/run-glyph";
import { Button } from "~/components/ui/button";
import { formatAge } from "~/lib/age";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";
import { type OutputChipEntry, outputEntryKey } from "~/lib/output-chips";
import { failureClass } from "~/lib/run-status";
import { attemptLink } from "~/lib/step-link";
import type { StepLine, StepRunLine } from "~/lib/step-runs";

type FlowNodePanelProps = {
  taskId: string;
  line: StepLine;
  outputs: readonly OutputChipEntry[];
  now: Date;
};

function RunRow({
  taskId,
  stepRun,
  now,
}: {
  taskId: string;
  stepRun: StepRunLine;
  now: Date;
}) {
  return (
    <li className="flex h-10 items-center gap-2 border-t px-3 text-item">
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        <RunGlyph look={stepRun.look} />
      </span>
      <span className="shrink-0 truncate font-mono">{stepRun.label}</span>
      <span className="min-w-0 flex-1 truncate text-detail-muted">
        {stepRun.note}
      </span>
      <span className="shrink-0 text-detail-muted tabular-nums">
        {stepRun.live ? "now" : formatAge(new Date(stepRun.at), now)}
      </span>
      {stepRun.target === null ? null : (
        <Button asChild variant="outline" size="sm">
          <Link
            {...attemptLink(taskId, {
              target: stepRun.target,
              attempt: stepRun.attempt,
            })}
          >
            Open<span className="sr-only"> {stepRun.label}</span>
          </Link>
        </Button>
      )}
    </li>
  );
}

function OutputsSection({ outputs }: { outputs: readonly OutputChipEntry[] }) {
  if (outputs.length === 0) return null;
  return (
    <>
      <p className="border-t px-3 py-2 text-detail-muted">Outputs</p>
      <dl aria-label="Outputs" className="flex flex-col gap-2 px-3 pb-3">
        {outputs.map((entry) => (
          <div
            key={outputEntryKey(entry)}
            className="flex min-w-0 flex-col items-start gap-1"
          >
            <dt className="font-mono text-detail-muted">{entry.output.key}</dt>
            <dd className="max-w-full min-w-0">
              <OutputChip entry={entry} />
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function FlowNodePanel({
  taskId,
  line,
  outputs,
  now,
}: FlowNodePanelProps) {
  const log = line.kind === "log";
  const Icon = log ? Lock : SquareTerminal;
  return (
    <section
      aria-label={`Step ${line.id}`}
      className="flex min-w-0 flex-col border-t @2xl:w-80 @2xl:shrink-0 @2xl:border-t-0 @2xl:border-l"
    >
      <div className="flex flex-col gap-1 p-3">
        <p className="truncate font-mono font-semibold text-item">
          {line.name}
        </p>
        <p className="flex items-center gap-1.5 text-detail-muted">
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{log ? "Log" : "Session"}</span>
        </p>
        <p className="flex items-center gap-1.5 text-item">
          <RunGlyph look={line.look} />
          <span className={cn(failureClass(line.look))}>{line.state}</span>
        </p>
      </div>
      <OutputsSection outputs={outputs} />
      <p className="border-t px-3 py-2 text-detail-muted">
        {`${log ? "Rounds" : "Sessions"} · ${formatCount(line.stepRuns.length)}`}
      </p>
      <ul aria-label={log ? "Rounds" : "Sessions"}>
        {line.stepRuns.map((stepRun) => (
          <RunRow
            key={stepRun.key}
            taskId={taskId}
            stepRun={stepRun}
            now={now}
          />
        ))}
      </ul>
    </section>
  );
}

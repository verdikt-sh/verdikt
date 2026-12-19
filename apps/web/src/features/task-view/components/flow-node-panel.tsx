import { Link } from "@tanstack/react-router";
import { Lock, SquareTerminal } from "lucide-react";

import { StatusGlyph } from "~/components/status-glyph";
import { Button } from "~/components/ui/button";
import { formatAge } from "~/lib/age";
import { formatCount } from "~/lib/format";
import { statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import type { StepLine, StepRunLine } from "~/lib/step-runs";

type FlowNodePanelProps = {
  taskId: string;
  line: StepLine;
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
        <StatusGlyph status={statusLook(stepRun.status).glyph} />
      </span>
      <span className="shrink-0 truncate font-mono">{stepRun.label}</span>
      <span className="min-w-0 flex-1 truncate text-detail-muted">
        {stepRun.note}
      </span>
      <span className="shrink-0 text-detail-muted tabular-nums">
        {stepRun.live ? "now" : formatAge(new Date(stepRun.at), now)}
      </span>
      <Button asChild variant="outline" size="sm">
        <Link {...stepLink(taskId, stepRun.target)}>
          Open<span className="sr-only"> {stepRun.label}</span>
        </Link>
      </Button>
    </li>
  );
}

export function FlowNodePanel({ taskId, line, now }: FlowNodePanelProps) {
  const log = line.kind === "log";
  const Icon = log ? Lock : SquareTerminal;
  return (
    <section
      aria-label={`Step ${line.id}`}
      className="flex min-w-0 flex-col border-t md:w-80 md:shrink-0 md:border-t-0 md:border-l"
    >
      <div className="flex flex-col gap-1 p-3">
        <p className="truncate font-mono font-semibold text-item">{line.id}</p>
        <p className="flex items-center gap-1.5 text-detail-muted">
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{log ? "Log" : "Session"}</span>
        </p>
        <p className="flex items-center gap-1.5 text-item">
          <StatusGlyph status={statusLook(line.status).glyph} />
          <span>{line.state}</span>
        </p>
      </div>
      <p className="border-t px-3 py-2 text-detail-muted">
        {`${log ? "Runs" : "Sessions"} · ${formatCount(line.stepRuns.length)}`}
      </p>
      <ul aria-label={log ? "Runs" : "Sessions"}>
        {line.stepRuns.map((stepRun) => (
          <RunRow
            key={stepRun.seq}
            taskId={taskId}
            stepRun={stepRun}
            now={now}
          />
        ))}
      </ul>
    </section>
  );
}

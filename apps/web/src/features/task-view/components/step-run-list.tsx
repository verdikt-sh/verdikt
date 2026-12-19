import { Link } from "@tanstack/react-router";
import { Lock, SquareTerminal } from "lucide-react";

import { StatusGlyph } from "~/components/status-glyph";
import { Badge } from "~/components/ui/badge";
import { formatAge } from "~/lib/age";
import { formatCount } from "~/lib/format";
import { statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import type { StepRunLine, StepLine } from "~/lib/step-runs";

type StepRunListProps = {
  taskId: string;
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
  line,
  current,
  now,
}: {
  taskId: string;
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
    </li>
  );
}

export function StepRunList({ taskId, lines, current, now }: StepRunListProps) {
  return (
    <ol aria-label="Steps" className="border-t">
      {lines.map((line) => (
        <StepRow
          key={line.id}
          taskId={taskId}
          line={line}
          current={line.index === current}
          now={now}
        />
      ))}
    </ol>
  );
}

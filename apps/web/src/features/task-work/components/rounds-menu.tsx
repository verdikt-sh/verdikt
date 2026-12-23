import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";

import { useStepsOfRun } from "~/api/flow.queries";
import { useScriptRuns } from "~/api/script.queries";
import { StatusGlyph } from "~/components/status-glyph";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { MESSAGES } from "~/lib/messages";
import { earlierAttemptOf } from "~/lib/step-attempts";
import { attemptLink } from "~/lib/step-link";
import { stepRunsAt, type StepRunLine } from "~/lib/step-runs";

type RoundsMenuProps = {
  taskId: string;
  runId: string;
  seq: number;
  round: number;
  attempt: number | null;
  sessionId: string | null;
};

export function RoundsMenu({
  taskId,
  runId,
  seq,
  round: shownRound,
  attempt,
  sessionId,
}: RoundsMenuProps) {
  const read = useStepsOfRun(runId);
  const scripts = useScriptRuns(runId);
  const now = useNow();
  if (read.failed || scripts.failed) {
    if (shownRound === 0) return null;
    return (
      <span className="min-w-0 truncate text-detail-muted">
        {MESSAGES["FLOW_STEP.RUNS_NOT_LOADED"].text}
      </span>
    );
  }
  if (read.steps === null || scripts.loading) return null;
  const rounds = stepRunsAt({
    run: read.steps,
    scripts: scripts.runs,
    seq,
    attempt:
      sessionId === null
        ? attempt
        : earlierAttemptOf(read.steps, { seq, sessionId }),
  });
  if (rounds === null) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost-muted"
          size="xs"
          className="group/rounds max-w-48 shrink-0"
        >
          <span className="truncate">{rounds.title}</span>
          <ChevronDown
            aria-hidden="true"
            className="opacity-0 group-hover/rounds:opacity-100 group-focus-visible/rounds:opacity-100 group-aria-expanded/rounds:opacity-100"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72" size="compact">
        <DropdownMenuLabel>
          {rounds.kind === "log" ? "Runs" : "Sessions"} of {rounds.stepId}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={rounds.shown}>
          {rounds.stepRuns.map((stepRun) => (
            <DropdownMenuRadioItem
              key={stepRun.key}
              value={stepRun.key}
              disabled={stepRun.target === null}
              asChild={stepRun.target !== null}
            >
              {stepRun.target === null ? (
                <StepRunItem stepRun={stepRun} now={now} />
              ) : (
                <Link
                  {...attemptLink(taskId, {
                    target: stepRun.target,
                    attempt: stepRun.attempt,
                  })}
                >
                  <StepRunItem stepRun={stepRun} now={now} />
                </Link>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StepRunItem({ stepRun, now }: { stepRun: StepRunLine; now: Date }) {
  return (
    <>
      {stepRun.live && <StatusGlyph status="working" />}
      <span className="min-w-0 flex-1 truncate">
        {stepRun.pick}
        <span className="sr-only">, </span>
      </span>
      <span className="shrink-0 text-detail-muted">
        {stepRun.live
          ? stepRun.note
          : `${stepRun.note} · ${formatAge(new Date(stepRun.at), now)}`}
      </span>
    </>
  );
}

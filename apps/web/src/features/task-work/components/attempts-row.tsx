import { Link } from "@tanstack/react-router";

import { useStepsOfRun } from "~/api/flow.queries";
import { Button } from "~/components/ui/button";
import { formatCount } from "~/lib/format";
import { attemptsAt, earlierAttemptOf } from "~/lib/step-attempts";
import { attemptLink } from "~/lib/step-link";

type AttemptsRowProps = {
  taskId: string;
  runId: string;
  seq: number;
  attempt: number | null;
  sessionId: string | null;
};

export function AttemptsRow({
  taskId,
  runId,
  seq,
  attempt,
  sessionId,
}: AttemptsRowProps) {
  const { steps } = useStepsOfRun(runId);
  const attempts = steps === null ? [] : attemptsAt(steps, seq);
  if (steps === null || attempts.length < 2) {
    return null;
  }
  const shown =
    sessionId === null ? attempt : earlierAttemptOf(steps, { seq, sessionId });
  return (
    <nav
      aria-label="Attempts"
      className="flex h-header-row shrink-0 items-center gap-1 overflow-x-auto border-b px-4"
    >
      {attempts.map((played) => {
        const current = played.attempt === shown;
        const label = `Attempt ${formatCount(played.number)}`;
        const look = {
          size: "xs" as const,
          variant: current ? ("outline" as const) : ("ghost-muted" as const),
          className: "shrink-0",
        };
        return played.target === null ? (
          <Button key={played.number} {...look} disabled>
            {label}
          </Button>
        ) : (
          <Button key={played.number} {...look} asChild>
            <Link
              {...attemptLink(taskId, {
                target: played.target,
                attempt: played.attempt,
              })}
              aria-current={current ? "page" : undefined}
            >
              {label}
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}

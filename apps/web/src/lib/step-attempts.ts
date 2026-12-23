import type {
  StepAttempt,
  StepRun,
  StepsOfRun,
  StepTarget,
  StepWithRuns,
} from "@repo/sdk";

export type PlayedAttempt = {
  stepRun: StepRun;
  attempt: number | null;
  number: number;
  status: StepAttempt["status"];
  exitCode: number | null;
  target: StepTarget | null;
  startedAt: string;
  endedAt: string | null;
};

function earlierTargetOf(
  stepRun: StepRun,
  { sessionId }: StepAttempt,
): StepTarget | null {
  if (sessionId !== null) return { kind: "session", sessionId };
  return stepRun.target.kind === "step" ? stepRun.target : null;
}

function attemptsOf(stepRun: StepRun): Omit<PlayedAttempt, "number">[] {
  return [
    ...stepRun.attempts.slice(0, -1).map((earlier) => ({
      stepRun,
      attempt: earlier.attempt,
      status: earlier.status,
      exitCode: earlier.exitCode,
      target: earlierTargetOf(stepRun, earlier),
      startedAt: earlier.startedAt,
      endedAt: earlier.endedAt,
    })),
    {
      stepRun,
      attempt: null,
      status: stepRun.status,
      exitCode: stepRun.attempts.at(-1)?.exitCode ?? null,
      target: stepRun.target,
      startedAt: stepRun.startedAt,
      endedAt: stepRun.endedAt,
    },
  ];
}

export function hasEarlierAttempts(
  step: Pick<StepWithRuns, "stepRuns">,
): boolean {
  return step.stepRuns.some(({ attempts }) => attempts.length > 1);
}

export function playedAttempts(step: StepWithRuns): PlayedAttempt[] {
  const counts = new Map<number | null, number>();
  return step.stepRuns.flatMap(attemptsOf).map((played) => {
    const item = played.stepRun.item?.index ?? null;
    const number = (counts.get(item) ?? 0) + 1;
    counts.set(item, number);
    return { ...played, number };
  });
}

export function attemptNumberAt(
  steps: StepsOfRun | null,
  { seq, attempt }: { seq: number; attempt: number | null },
): number | null {
  const played = steps?.steps
    .flatMap(playedAttempts)
    .find((one) => one.stepRun.seq === seq && one.attempt === attempt);
  return played?.number ?? null;
}

export function earlierAttemptOf(
  steps: StepsOfRun,
  { seq, sessionId }: { seq: number; sessionId: string },
): number | null {
  return (
    steps.steps
      .flatMap(playedAttempts)
      .find(
        ({ stepRun, target }) =>
          stepRun.seq === seq &&
          target?.kind === "session" &&
          target.sessionId === sessionId,
      )?.attempt ?? null
  );
}

export function isEarlierSession(
  runs: readonly {
    steps: readonly {
      earlierSessionIds: readonly string[];
      sub: {
        steps: readonly { earlierSessionIds: readonly string[] }[];
      } | null;
    }[];
  }[],
  sessionId: string,
): boolean {
  return runs.some(({ steps }) =>
    steps.some((step) =>
      [step, ...(step.sub?.steps ?? [])].some(({ earlierSessionIds }) =>
        earlierSessionIds.includes(sessionId),
      ),
    ),
  );
}

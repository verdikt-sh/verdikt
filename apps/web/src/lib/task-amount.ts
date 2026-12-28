import type { Amount, TaskCost } from "@repo/sdk";

export type AttemptPlace = {
  runId: string;
  seq: number;
  attempt: number | null;
  earlier: readonly number[];
};

export function isNothing({ usd, notKnown }: Amount): boolean {
  return usd === 0 && notKnown.length === 0;
}

export function summedAmount(parts: readonly (Amount | null)[]): Amount | null {
  const amounts = parts.filter((part) => part !== null);
  if (amounts.length === 0) {
    return null;
  }
  const known = amounts.flatMap(({ usd }) => (usd === null ? [] : [usd]));
  return {
    usd: known.length === 0 ? null : known.reduce((sum, usd) => sum + usd, 0),
    notKnown: amounts.flatMap(({ notKnown }) => notKnown),
  };
}

function shownOf(amounts: readonly Amount[]): Amount | null {
  return summedAmount(amounts.filter((amount) => !isNothing(amount)));
}

export function runAmount(cost: TaskCost | null, runId: string): Amount | null {
  return shownOf(
    (cost?.runs ?? [])
      .filter((run) => run.runId === runId || run.parent?.runId === runId)
      .map(({ amount }) => amount),
  );
}

export function sessionAmount(
  cost: TaskCost | null,
  sessionId: string,
): Amount | null {
  return shownOf(
    (cost?.sessions ?? [])
      .filter((session) => session.sessionId === sessionId)
      .map(({ amount }) => amount),
  );
}

export function attemptAmount(
  cost: TaskCost | null,
  { runId, seq, attempt, earlier }: AttemptPlace,
): Amount | null {
  const isHere = (step: TaskCost["runs"][number]["parent"]) =>
    step?.runId === runId &&
    step.seq === seq &&
    (attempt === null
      ? !earlier.includes(step.attempt)
      : step.attempt === attempt);
  return shownOf(
    [
      ...(cost?.steps ?? []).filter(isHere),
      ...(cost?.runs ?? []).filter(({ parent }) => isHere(parent)),
    ].map(({ amount }) => amount),
  );
}

export function lineAmounts(
  cost: TaskCost | null,
  {
    runId,
    stepRuns,
  }: {
    runId: string;
    stepRuns: readonly { seq: number; attempt: number | null }[];
  },
): (Amount | null)[] {
  return stepRuns.map(({ seq, attempt }) =>
    attemptAmount(cost, {
      runId,
      seq,
      attempt,
      earlier: stepRuns.flatMap((other) =>
        other.seq === seq && other.attempt !== null ? [other.attempt] : [],
      ),
    }),
  );
}

import type { StepTarget, TaskRunStep } from "@repo/sdk";

import { formatCounted, type Noun } from "~/lib/format";

const SESSION: Noun = { one: "session", other: "sessions" };

export function sessionsOf(
  stepRuns: readonly {
    target: StepTarget;
    earlierSessionIds: readonly string[];
  }[],
): Set<string> {
  return new Set(
    stepRuns.flatMap(({ target, earlierSessionIds }) => [
      ...earlierSessionIds,
      ...(target.kind === "session" ? [target.sessionId] : []),
    ]),
  );
}

export function standaloneSessions<Session extends { id: string }>(
  sessions: readonly Session[],
  runs: readonly {
    steps: readonly Pick<TaskRunStep, "target" | "earlierSessionIds" | "sub">[];
  }[],
): Session[] {
  const inRuns = sessionsOf(
    runs.flatMap((run) =>
      run.steps.flatMap((step) => [step, ...(step.sub?.steps ?? [])]),
    ),
  );
  return sessions.filter(({ id }) => !inRuns.has(id));
}

export function formatSessions(count: number): string {
  return formatCounted(count, SESSION);
}

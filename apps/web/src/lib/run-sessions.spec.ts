import type { TaskRunStep } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  formatSessions,
  sessionsOf,
  standaloneSessions,
} from "~/lib/run-sessions";

function sessionStep(seq: number, sessionId: string): TaskRunStep {
  return {
    agent: "claude",
    workflow: null,
    seq,
    stepId: `step-${String(seq)}`,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    kept: false,
    variants: null,
    keepFailure: null,
    status: "success",
    target: { kind: "session", sessionId },
    item: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    sub: null,
  };
}

function scriptStep(seq: number): TaskRunStep {
  return {
    ...sessionStep(seq, ""),
    target: { kind: "step", runId: "run-1", seq },
  };
}

it("gives the sessions step runs played in, once each", () => {
  expect(
    sessionsOf([
      sessionStep(0, "plan"),
      sessionStep(1, "review"),
      sessionStep(2, "review"),
    ]),
  ).toEqual(new Set(["plan", "review"]));
});

it("leaves out the steps that ran a script, which hold no session", () => {
  expect(sessionsOf([scriptStep(0), sessionStep(1, "fix")])).toEqual(
    new Set(["fix"]),
  );
});

it("gives no session when no step was played yet", () => {
  expect(sessionsOf([])).toEqual(new Set());
});

it("keeps the standalone sessions: those no step run of any run of the task plays", () => {
  const sessions = [{ id: "plan" }, { id: "explore" }, { id: "review" }];
  expect(
    standaloneSessions(sessions, [
      { steps: [sessionStep(0, "plan")] },
      { steps: [scriptStep(0), sessionStep(1, "review")] },
    ]),
  ).toEqual([{ id: "explore" }]);
  expect(standaloneSessions(sessions, [])).toEqual(sessions);
});

it("counts a session a sub-step of a flow: step plays as one of the run's", () => {
  const final: TaskRunStep = {
    ...scriptStep(1),
    sub: {
      runId: "run-2",
      flowName: "final",
      status: "running",
      stop: null,
      paused: false,
      stepIndex: 0,
      stepCount: 1,
      steps: [sessionStep(0, "tell")],
    },
  };
  expect(
    standaloneSessions(
      [{ id: "plan" }, { id: "tell" }, { id: "explore" }],
      [{ steps: [sessionStep(0, "plan"), final] }],
    ),
  ).toEqual([{ id: "explore" }]);
});

it("names a count of sessions", () => {
  expect(formatSessions(1)).toBe("1 session");
  expect(formatSessions(2)).toBe("2 sessions");
});

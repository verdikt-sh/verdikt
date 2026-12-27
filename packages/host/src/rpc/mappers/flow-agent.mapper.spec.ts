import type { StepsOfRunResponseDto } from "@repo/core/modules/flow/queries/get-steps-of-run/get-steps-of-run.response.dto";
import type { ListTaskRunsResponseDto } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";
import type { AgentName as CoreAgentName } from "@repo/core/modules/session/session.service";
import { toChoiceSuspension } from "@repo/host/rpc/mappers/flow-run-step.mapper";
import { toStepsOfRun } from "@repo/host/rpc/mappers/flow-steps-of-run.mapper";
import { toTaskRuns } from "@repo/host/rpc/mappers/flow-task-runs.mapper";
import type { AgentName } from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

const SESSION = { kind: "session" as const, sessionId: "session-1" };

function stepRun(seq: number, agent: "claude" | "codex" | null) {
  return {
    seq,
    stepId: `step-${String(seq)}`,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    status: "success" as const,
    target: SESSION,
    item: null,
    kept: false,
    variants: null,
    keepFailure: null,
    lane: null,
    workspace: "shared" as const,
    merge: null,
    join: null,
    resolving: null,
    agent,
    workflow: null,
    sub: null,
  };
}

it("names the same agents in the contract and in core's catalog", () => {
  expectTypeOf<AgentName>().toEqualTypeOf<CoreAgentName>();
});

it("gives a task's run the task's agent, and each step run its own, none for a script, an ask or a choose", () => {
  const read: ListTaskRunsResponseDto = {
    runs: [
      {
        taskId: "task-1",
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 3,
        steps: [stepRun(0, "claude"), stepRun(1, "codex"), stepRun(2, null)],
        outputs: [],
        agent: "claude",
      },
    ],
  };

  const [run] = toTaskRuns(read).runs;

  expect(run?.agent).toBe("claude");
  expect(run?.steps.map(({ agent }) => agent)).toEqual([
    "claude",
    "codex",
    null,
  ]);
});

it("gives each step of a run's flow and each of its step runs its agent", () => {
  const read: StepsOfRunResponseDto = {
    startedAt: "2026-12-01T10:00:00.000Z",
    source: null,
    inputs: [],
    steps: [
      {
        id: "review",
        kind: "skill",
        does: "review",
        next: [],
        status: "success",
        session: "new",
        max: null,
        agent: "codex",
        stepRuns: [
          {
            ...stepRun(0, "codex"),
            outputs: [],
            answer: null,
            startedAt: "2026-12-01T10:00:00.000Z",
            endedAt: null,
            attempts: [],
          },
        ],
      },
      {
        id: "check",
        kind: "script",
        does: "scripts/check.sh",
        next: [],
        status: null,
        session: null,
        max: null,
        agent: null,
        stepRuns: [],
      },
    ],
  };

  const steps = toStepsOfRun(read)?.steps ?? [];

  expect(
    steps.map(({ agent, stepRuns }) => [
      agent,
      stepRuns.map((played) => played.agent),
    ]),
  ).toEqual([
    ["codex", ["codex"]],
    [null, []],
  ]);
});

it("gives each variant of a choice the agent that played it, and none for a script's", () => {
  const variant = {
    flow: null,
    stepCount: null,
    durationMs: 420_000,
    rank: null,
    score: null,
    why: [],
    dir: null,
    ruledOut: null,
  };

  const choice = toChoiceSuspension({
    kind: "choice",
    question: null,
    variants: [
      { ...variant, label: "terse", kind: "skill", agent: "codex" },
      { ...variant, label: "check", kind: "script", agent: null },
    ],
    suggested: null,
    reasons: [],
    variantStep: false,
    notify: null,
  });

  expect(choice.variants.map(({ label, agent }) => [label, agent])).toEqual([
    ["terse", "codex"],
    ["check", null],
  ]);
});

it("writes the sub-flow and the step count of a flow variant of a choice", () => {
  const choice = toChoiceSuspension({
    kind: "choice",
    question: null,
    variants: [
      {
        label: "careful",
        kind: "flow",
        agent: null,
        flow: "ship-careful",
        stepCount: 4,
        durationMs: 1_140_000,
        rank: 1,
        score: 0.86,
        why: [],
        dir: ".verdikt/runs/r1/try/careful",
        ruledOut: null,
      },
    ],
    suggested: "careful",
    reasons: [],
    variantStep: true,
    notify: null,
  });

  expect(choice.variants).toEqual([
    {
      label: "careful",
      kind: "flow",
      agent: null,
      flow: "ship-careful",
      stepCount: 4,
      durationMs: 1_140_000,
      rank: 1,
      score: 0.86,
      why: [],
      dir: ".verdikt/runs/r1/try/careful",
      ruledOut: null,
    },
  ]);
});

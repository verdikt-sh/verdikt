import { expect, it } from "vitest";

import { newSessionLabel, startsStandalone } from "~/lib/new-session-label";

it("says New session in a task that runs no flow", () => {
  expect(newSessionLabel(false)).toBe("New session");
});

it("says New standalone session in a task that has a flow run", () => {
  expect(newSessionLabel(true)).toBe("New standalone session");
});

const MINE = { pickedUp: null };

it("starts a session standalone in a task that has a flow run, never in one without", () => {
  expect(startsStandalone(MINE, [])).toBe(false);
  expect(
    startsStandalone(MINE, [
      {
        agent: "claude",
        taskId: "task-1",
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "success",
        stop: null,
        paused: false,
        stepIndex: 0,
        stepCount: 1,
        outputs: [],
        steps: [],
      },
    ]),
  ).toBe(true);
});

it("starts a session standalone in the task of a member, flow run or not", () => {
  const pickedUp = { memberName: "Sam", memberTaskState: "on" } as const;
  expect(startsStandalone({ pickedUp }, [])).toBe(true);
});

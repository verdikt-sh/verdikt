import type { Amount, TaskCost } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  attemptAmount,
  runAmount,
  sessionAmount,
  summedAmount,
} from "~/lib/task-amount";

const GONE = {
  reason: "file-gone",
  sessions: 1,
  taskId: "task",
  taskTitle: "Fix the login",
  agent: "Claude",
  model: null,
} as const;

function usd(amount: number | null): Amount {
  return { usd: amount, notKnown: amount === null ? [GONE] : [] };
}

function at(number: number) {
  return { runId: "run", seq: 0, attempt: number };
}

function attempt(number: number, amount: number) {
  return { ...at(number), amount: usd(amount) };
}

const COST: TaskCost = {
  total: usd(7),
  runs: [
    { runId: "run", parent: null, amount: usd(7) },
    { runId: "failed sub", parent: at(1), amount: usd(24) },
    { runId: "sub", parent: at(2), amount: usd(6) },
  ],
  steps: [attempt(0, 1), attempt(1, 2), attempt(2, 4)],
  sessions: [{ sessionId: "quiet", amount: usd(0) }],
};

describe("the amounts of a task", () => {
  it("keeps an amount unknown only when nothing of it is known", () => {
    expect(summedAmount([])).toBeNull();
    expect(summedAmount([null, usd(null)])?.usd).toBeNull();
    expect(summedAmount([usd(null), usd(2)])).toEqual({
      usd: 2,
      notKnown: [GONE],
    });
  });

  it("tells the last of three attempts of a step from the two before", () => {
    const place = { ...at(0), earlier: [0, 1] };
    const cost = { ...COST, runs: [] };

    expect(attemptAmount(cost, { ...place, attempt: 0 })?.usd).toBe(1);
    expect(attemptAmount(cost, { ...place, attempt: 1 })?.usd).toBe(2);
    expect(attemptAmount(cost, { ...place, attempt: null })?.usd).toBe(4);
  });

  it("adds what each flow a run started cost, to the attempt that started it", () => {
    const place = { ...at(0), earlier: [0, 1] };

    expect(runAmount(COST, "run")?.usd).toBe(37);
    expect(runAmount(COST, "sub")?.usd).toBe(6);
    expect(attemptAmount(COST, { ...place, attempt: 1 })?.usd).toBe(26);
    expect(attemptAmount(COST, { ...place, attempt: null })?.usd).toBe(10);
  });

  it("shows nothing beside what cost nothing, or before the cost is read", () => {
    expect(sessionAmount(COST, "quiet")).toBeNull();
    expect(runAmount(null, "run")).toBeNull();
  });
});

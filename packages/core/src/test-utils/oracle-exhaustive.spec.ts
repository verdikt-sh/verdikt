import { type Driver, type Oracle } from "@repo/core/test-utils/oracle";
import {
  type Exhaustive,
  type Exploration,
  explore,
  type Limits,
  ranked,
  type Settings,
} from "@repo/core/test-utils/oracle-exhaustive";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

type Press = "up" | "down" | "reset";

interface History {
  from: number;
  presses: readonly Press[];
}

const NO_LIMITS: Limits = { depth: null, histories: null, milliseconds: null };

function pressed(count: number, press: Press): number {
  if (press === "reset") return 0;
  return press === "up" ? Math.min(count + 1, 3) : Math.max(count - 1, 0);
}

function countsOf({ from, presses }: History): number[] {
  const counts = [from];
  for (const press of presses) counts.push(pressed(counts.at(-1) ?? 0, press));
  return counts;
}

const holds: Driver<History> = (history, observe) => {
  for (const count of countsOf(history)) observe("count", count);
};

const COUNTER: Oracle<History> = {
  name: "a counter from 0 to 3",
  owns: [],
  laws: [{ id: "counts", statement: "counts its presses", authority: "test" }],
  limits: "none",
  checkpoints: { count: "counts" },
  histories: fc.constant({ from: 0, presses: [] }),
  constructed: {},
  model: (history) =>
    countsOf(history).map((value) => ({ checkpoint: "count", value })),
  driver: holds,
  reach: { states: [], classify: () => [] },
  calibrations: [],
};

const EVERY_PRESS: Exhaustive<History, number, Press> = {
  starts: { "from zero": 0 },
  actions: { up: "up", down: "down", reset: "reset" },
  history: ({ start, actions }) => ({ from: start, presses: actions }),
  admissible: null,
  state: {
    model: (history) => countsOf(history).at(-1),
    observed: (trace) => trace.at(-1)?.value,
  },
};

function breaksOn(broken: readonly Press[]): Driver<History> {
  return (history, observe) => {
    const counts = countsOf(history);
    observe("count", counts[0]);
    for (const [index] of history.presses.entries()) {
      const last = history.presses.slice(
        Math.max(0, index + 1 - broken.length),
        index + 1,
      );
      const isBroken = last.join() === broken.join();
      observe("count", isBroken ? "broken" : counts[index + 1]);
    }
  };
}

interface Run {
  driver?: Driver<History>;
  exhaustive?: Partial<Exhaustive<History, number, Press>>;
  limits?: Partial<Limits>;
  prunes?: boolean;
  known?: NonNullable<Settings["known"]>;
  now?: () => number;
}

const UP_DOWN = {
  law: "counts",
  start: "from zero",
  actions: ["up", "down"],
};

function run({
  driver = holds,
  known = [],
  exhaustive = {},
  limits = {},
  prunes = false,
  now = () => 0,
}: Run): Promise<Exploration> {
  return explore(
    { oracle: COUNTER, driver, exhaustive: { ...EVERY_PRESS, ...exhaustive } },
    {
      limits: { ...NO_LIMITS, ...limits },
      prunes,
      known,
      now,
      onDepth: () => Promise.resolve(),
    },
  );
}

describe("explore", () => {
  it("runs every start alone, then every sequence of each length", async () => {
    const seen: string[] = [];
    const result = await run({
      limits: { depth: 2 },
      driver: (history, observe) => {
        seen.push(history.presses.join(" "));
        return holds(history, observe);
      },
    });

    expect(seen).toEqual([
      "",
      "up",
      "down",
      "reset",
      ...["up", "down", "reset"].flatMap((first) =>
        ["up", "down", "reset"].map((second) => `${first} ${second}`),
      ),
    ]);
    expect(result).toMatchObject({
      status: "passed",
      stoppedBy: "depth",
      completedDepth: 2,
      histories: 13,
      cut: null,
      failure: null,
    });
    expect(result.depths.map(({ histories }) => histories)).toEqual([1, 3, 9]);
  });

  it.each([true, false])(
    "finds a bug that needs 4 actions at depth 4 and not before, pruning: %s",
    async (prunes) => {
      const driver = breaksOn(["up", "up", "up", "down"]);

      await expect(
        run({ driver, prunes, limits: { depth: 3 } }),
      ).resolves.toMatchObject({ status: "passed", completedDepth: 3 });
      await expect(
        run({ driver, prunes, limits: { depth: 9 } }),
      ).resolves.toMatchObject({
        status: "failed",
        stoppedBy: "failure",
        completedDepth: 3,
        failure: {
          start: "from zero",
          actions: ["up", "up", "up", "down"],
          violation: { law: { id: "counts" }, observed: { value: "broken" } },
          replays: { run: 3, broken: 3 },
        },
      });
    },
  );

  it("says when a failure does not come back on a replay", async () => {
    let runs = 0;
    const result = await run({
      driver: (history, observe) => {
        runs += 1;
        return runs === 2 ? observe("count", "once") : holds(history, observe);
      },
    });

    expect(result.failure?.replays).toEqual({ run: 3, broken: 0 });
  });

  it("does not report a depth the number of histories cut as completed", async () => {
    await expect(run({ limits: { histories: 8 } })).resolves.toMatchObject({
      status: "passed",
      stoppedBy: "histories",
      completedDepth: 1,
      histories: 8,
      cut: { depth: 2, histories: 4 },
    });
  });

  it("does not report a depth the time cut as completed", async () => {
    let time = 0;
    await expect(
      run({
        limits: { milliseconds: 6 },
        now: () => time,
        driver: (history, observe) => {
          time += 1;
          return holds(history, observe);
        },
      }),
    ).resolves.toMatchObject({
      stoppedBy: "time",
      completedDepth: 1,
      cut: { depth: 2, histories: 2 },
    });
  });

  it("cuts nothing when the limit falls on the end of a depth", async () => {
    await expect(run({ limits: { histories: 4 } })).resolves.toMatchObject({
      completedDepth: 1,
      cut: null,
    });
  });

  it("completed no depth when the starts themselves are cut", async () => {
    await expect(run({ limits: { histories: 0 } })).resolves.toMatchObject({
      completedDepth: null,
    });
  });

  it("does not continue a sequence whose state was seen, and stops once every state was", async () => {
    await expect(run({ prunes: true })).resolves.toMatchObject({
      pruning: true,
      stoppedBy: "every state seen",
      completedDepth: 4,
      histories: 13,
      pruned: 9,
    });
  });

  it("misses with pruning a bug in a state nobody observes, which the run without finds", async () => {
    const driver = breaksOn(["down", "up"]);

    await expect(run({ driver, prunes: true })).resolves.toMatchObject({
      status: "passed",
    });
    await expect(run({ driver, limits: { depth: 2 } })).resolves.toMatchObject({
      failure: { actions: ["down", "up"] },
    });
  });

  it("refuses to prune on a key that holds nothing of the real subject", async () => {
    await expect(
      run({
        prunes: true,
        exhaustive: { state: { model: () => 0, observed: () => null } },
      }),
    ).rejects.toThrow("observes nothing");
  });

  it("tells apart two states that differ by an undefined and a null", async () => {
    const values = [undefined, null, "null", 0, -0];
    const result = await run({
      prunes: true,
      exhaustive: {
        starts: Object.fromEntries(
          values.map((_value, index) => [String(index), index]),
        ),
        state: {
          model: ({ from }) => ({ value: values[from] }),
          observed: () => "seen",
        },
      },
      limits: { depth: 0 },
    });

    expect(result.pruned).toBe(0);
  });

  it("refuses a state key it cannot compare whole", async () => {
    await expect(
      run({
        prunes: true,
        exhaustive: {
          state: { model: () => new Map([[1, 2]]), observed: () => "seen" },
        },
      }),
    ).rejects.toThrow("only plain objects");
  });

  it("does not prune an oracle that gives no state", async () => {
    await expect(
      run({ prunes: true, exhaustive: { state: null }, limits: { depth: 2 } }),
    ).resolves.toMatchObject({ pruning: false, histories: 13, pruned: 0 });
  });

  it.each([true, false])(
    "never runs nor continues an inadmissible sequence, pruning: %s",
    async (prunes) => {
      const seen: string[] = [];
      const result = await run({
        prunes,
        exhaustive: {
          admissible: ({ actions }) =>
            actions.length < 3 && actions[0] !== "down",
        },
        driver: (history, observe) => {
          seen.push(history.presses.join(" "));
          return holds(history, observe);
        },
      });

      expect(seen.filter((presses) => presses.startsWith("down"))).toEqual([]);
      expect(result).toMatchObject({
        completedDepth: 2,
        stoppedBy: prunes ? "every state seen" : "no sequence left",
      });
    },
  );
});

describe("explore, past a known failure", () => {
  it.each([true, false])(
    "goes on, leaves out what starts with it and says so, pruning: %s",
    async (prunes) => {
      const seen: string[] = [];
      const result = await run({
        prunes,
        known: [UP_DOWN],
        limits: { depth: 3 },
        driver: (history, observe) => {
          seen.push(history.presses.join(" "));
          return breaksOn(["up", "down"])(history, observe);
        },
      });

      expect(result).toMatchObject({
        status: "passed",
        completedDepth: 3,
        failure: null,
        known: [{ ...UP_DOWN, others: expect.any(Array) }],
      });
      expect(result.known[0]?.met).toBe(result.leftOut);
      expect(result.known[0]?.others[0]?.actions).toHaveLength(3);
      expect(seen).toContain("up down");
      expect(seen.filter((presses) => presses.startsWith("up down "))).toEqual(
        [],
      );
    },
  );

  it("still stops at the same law broken without the known actions", async () => {
    const result = await run({
      known: [UP_DOWN],
      driver: breaksOn(["down", "reset"]),
    });

    expect(result.failure?.actions).toEqual(["down", "reset"]);
  });

  it("leaves nothing out once the known failure is fixed", async () => {
    const result = await run({ known: [UP_DOWN], limits: { depth: 3 } });

    expect(result).toMatchObject({ histories: 40, leftOut: 0 });
    expect(result.known).toEqual([{ ...UP_DOWN, met: 0, others: [] }]);
  });
});

function isInstant(_value: number, key: string): boolean {
  return key.endsWith("At");
}

describe("ranked", () => {
  it("keeps the order of the instants and drops how far apart they are", () => {
    const near = { count: 7, createdAt: 10, rows: [{ updatedAt: 20 }] };
    const far = { count: 7, createdAt: 30, rows: [{ updatedAt: 90 }] };
    const same = { count: 7, createdAt: 30, rows: [{ updatedAt: 30 }] };

    expect(ranked(near, isInstant)).toEqual(ranked(far, isInstant));
    expect(ranked(near, isInstant)).not.toEqual(ranked(same, isInstant));
    expect(ranked(near, isInstant)).toMatchObject({ count: 7 });
  });
});

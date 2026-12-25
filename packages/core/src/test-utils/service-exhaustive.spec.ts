import { randomBytes } from "node:crypto";

import { PortCalls, type Verdict } from "@repo/core/test-utils/port-calls";
import type { Failure } from "@repo/core/test-utils/port-faults";
import {
  outcomeOf,
  playOrder,
  pumped,
  quiet,
  switchesAfter,
} from "@repo/core/test-utils/port-orders";
import {
  exploreService,
  type ServiceExploration,
  traceOf,
} from "@repo/core/test-utils/service-exhaustive";
import { scenarioProblems } from "@repo/core/test-utils/service-exhaustive-suite";
import {
  type Mode,
  ServicePlayer,
  type ServiceScenario,
} from "@repo/core/test-utils/service-player";
import { hasThreadPoolWork } from "@repo/core/test-utils/thread-pool-work";
import { afterEach, describe, expect, it, vi } from "vitest";

class Shelf {
  public count = 0;
  public log = "";

  public read(): Promise<number> {
    return Promise.resolve(this.count);
  }

  public write(count: number): Promise<void> {
    this.count = count;
    return Promise.resolve();
  }

  public note(mark: string): Promise<void> {
    this.log += mark;
    return Promise.resolve();
  }
}

type Work = (shelf: Shelf) => Promise<unknown>;

const REFUSED: Verdict = { kind: "reject", error: new Error("refused") };

const addOne: Work = async (shelf) => {
  await shelf.write((await shelf.read()) + 1);
};

function noting(marks: string): Work {
  return async (shelf) => {
    for (const mark of marks) await shelf.note(mark);
  };
}

function scenario(
  operations: Readonly<Record<string, Work>>,
  {
    offence = () => null,
    failures = [],
    stops = false,
  }: {
    offence?: (shelf: Shelf) => unknown;
    failures?: readonly Failure[];
    stops?: boolean;
  } = {},
): ServiceScenario<Shelf, Shelf> {
  return {
    name: "a shelf",
    owns: [],
    laws: [
      { id: "it-counts", statement: "counts", authority: "here", offence },
    ],
    limits: "none",
    modes: ["orders"],
    open: () => Promise.resolve(new Shelf()),
    control: (ports, shelf) => {
      ports.watch({ port: "SHELF", adapter: shelf });
    },
    operations,
    failures: () => failures,
    stops,
    observe: async (shelf, { startAgain }) => {
      await startAgain();
      return shelf;
    },
    close: () => Promise.resolve(),
    sabotages: [],
  };
}

function explored(
  subject: ServiceScenario<Shelf, Shelf>,
  {
    mode = "orders",
    depth = null,
    histories = null,
    stopsAtLaws = [],
  }: {
    mode?: Mode;
    depth?: number | null;
    histories?: number | null;
    stopsAtLaws?: readonly string[];
  } = {},
): Promise<ServiceExploration> {
  return exploreService(new ServicePlayer(subject, { mode, sabotage: null }), {
    limits: { depth, histories, milliseconds: null },
    stopsAtLaws,
    now: () => 0,
    onDepth: () => Promise.resolve(),
  });
}

const waits: Work = async (shelf) => {
  await shelf.note("a");
  await Promise.withResolvers<void>().promise;
};

const careless: Work = async (shelf) => {
  await shelf.note("a");
  void Promise.reject(new Error("forgotten"));
};

const careful: Work = async (shelf) => {
  await outcomeOf(() => shelf.note("a"));
  await outcomeOf(() => shelf.note("b"));
};

const forgetful: Work = async (shelf) => {
  await shelf.note("(");
  await outcomeOf(() => shelf.note("x"));
  await shelf.note(")");
};

describe("every order of overlapping operations", () => {
  it.each([
    [{ a: noting("ab"), b: noting("xy") }, 6],
    [{ a: noting("abc"), b: noting("xyz") }, 20],
    [{ a: noting("ab"), b: noting("xy"), c: noting("12") }, 90],
  ])(
    "plays each order of %o once, and says it played them all",
    async (operations, orders) => {
      const met: string[] = [];
      const result = await explored(
        scenario(operations, {
          offence: ({ log }) => {
            met.push(log);
            return null;
          },
        }),
      );

      expect(new Set(met).size).toBe(orders);
      expect(met).toHaveLength(orders);
      expect(result).toMatchObject({
        status: "passed",
        stoppedBy: "every plan played",
        coveredEverything: true,
        histories: orders,
      });
    },
  );

  it("finds a lost update by one switch, and the order plays again from its plan", async () => {
    const subject = scenario(
      { first: addOne, second: addOne },
      { offence: ({ count }) => (count === 2 ? null : { count }) },
    );
    const result = await explored(subject, { stopsAtLaws: ["it-counts"] });

    expect(result.stoppedBy).toBe("failure");
    expect(result.coveredEverything).toBe(false);
    expect(result.failures).toMatchObject([
      {
        law: { id: "it-counts" },
        offence: "{ count: 1 }",
        plan: ["2 second>SHELF.read"],
        replays: { run: 3, broken: 3 },
      },
    ]);
    const player = new ServicePlayer(subject, {
      mode: "orders",
      sabotage: null,
    });
    await expect(player.play(["2 second>SHELF.read"])).resolves.toMatchObject({
      law: { id: "it-counts" },
      steps: [
        { call: "first>SHELF.read" },
        { call: "second>SHELF.read" },
        { call: "second>SHELF.write" },
        { call: "first>SHELF.write" },
      ],
    });
  });

  it("never says it covered what a limit cut", async () => {
    const subject = scenario({ a: noting("abc"), b: noting("xyz") });

    await expect(explored(subject, { depth: 1 })).resolves.toMatchObject({
      status: "passed",
      stoppedBy: "depth",
      coveredEverything: false,
      completedDepth: 1,
    });
    await expect(explored(subject, { histories: 3 })).resolves.toMatchObject({
      stoppedBy: "histories",
      coveredEverything: false,
      completedDepth: 0,
      cut: { depth: 1, histories: 2 },
    });
  });

  it("says a plan the code no longer follows is not repeatable", async () => {
    const player = new ServicePlayer(scenario({ a: noting("a") }), {
      mode: "orders",
      sabotage: null,
    });

    await expect(player.play(["1 b>SHELF.note"])).resolves.toMatchObject({
      repeatable: false,
      law: null,
    });
  });

  it("groups the runs that break the same law the same way", async () => {
    const result = await explored(
      scenario({ a: noting("a"), b: noting("x") }, { offence: () => "always" }),
    );

    expect(result.failures).toHaveLength(1);
    expect(result.status).toBe("failed");
  });

  it("goes past the failure of a law it was not asked to stop at", async () => {
    const subject = scenario(
      { a: noting("a"), b: noting("x") },
      { offence: () => "always" },
    );
    const asked = await explored(subject, { stopsAtLaws: ["it-counts"] });
    const other = await explored(subject, { stopsAtLaws: ["another-law"] });

    expect(asked.stoppedBy).toBe("failure");
    expect(other.stoppedBy).toBe("every plan played");
  });

  it("tells two operations that wait for each other from two that end", async () => {
    const result = await explored(scenario({ waits, b: noting("x") }), {
      depth: 0,
    });

    expect(result.failures).toMatchObject([
      {
        law: { id: "every-operation-ends" },
        offence: "never ended: waits",
        outcomes: { waits: "still running", b: "ended" },
      },
    ]);
  });

  it("reports a rejection nobody handles, which would stop the host", async () => {
    const result = await explored(scenario({ careless, b: noting("x") }), {
      depth: 0,
    });

    expect(result.failures).toMatchObject([
      { law: { id: "no-rejection-is-unhandled" } },
    ]);
  });
});

describe("a fault at every port call", () => {
  const failures = [{ name: "refuses", verdict: REFUSED }];

  it("fails each call in turn, then each pair of calls", async () => {
    const met: string[] = [];
    const result = await explored(
      scenario(
        { careful },
        {
          failures,
          offence: ({ log }) => {
            met.push(log);
            return null;
          },
        },
      ),
      { mode: "faults" },
    );

    expect(met).toEqual(["ab", "b", "a", ""]);
    expect(result).toMatchObject({ calls: 2, coveredEverything: true });
  });

  it("stops the host at each call, and plays nothing after", async () => {
    const met: string[] = [];
    await explored(
      scenario(
        { a: noting("ab"), b: noting("x") },
        {
          stops: true,
          offence: ({ log }) => {
            met.push(log);
            return null;
          },
        },
      ),
      { mode: "faults" },
    );

    expect(met).toEqual(["abx", "", "a", "ab"]);
  });

  it("tells the scenario each answer it gave in place of a port", async () => {
    const met: unknown[] = [];
    const subject = scenario(
      { careful },
      {
        failures: [
          { name: "answers no", verdict: { kind: "answer", value: "no" } },
          { name: "refuses", verdict: REFUSED },
        ],
      },
    );
    await explored(
      {
        ...subject,
        observe: async (shelf, { answers, startAgain }) => {
          met.push(answers);
          await startAgain();
          return shelf;
        },
      },
      { mode: "faults", depth: 1 },
    );

    const no = { call: "SHELF.note", value: "no" };
    expect(met).toEqual([[], [no], [], [no], []]);
  });

  it("finds the one call whose failure breaks a law", async () => {
    const result = await explored(
      scenario(
        { forgetful },
        {
          failures,
          offence: ({ log }) =>
            log.startsWith("(") && !log.endsWith(")") ? "left open" : null,
        },
      ),
      { mode: "faults", depth: 1 },
    );

    expect(result.failures).toMatchObject([
      {
        plan: ["3 forgetful>SHELF.note: refuses"],
        outcomes: { forgetful: "rejected: refused" },
        replays: { run: 3, broken: 3 },
      },
    ]);
    expect(result.failures[0]?.trace).toEqual([
      "1 forgetful>SHELF.note: runs",
      "2 forgetful>SHELF.note: runs",
      "3 forgetful>SHELF.note: refuses",
    ]);
  });
});

describe("playOrder", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("tells apart two calls an operation makes at once", async () => {
    const shelf = new Shelf();
    const ports = new PortCalls();
    ports.watch({ port: "SHELF", adapter: shelf });
    await shelf.note("");
    const both = (): Promise<unknown> =>
      Promise.all([shelf.note("a"), shelf.note("b")]);
    const played = await playOrder(ports, {
      operations: { both },
      plan: ["1 both>SHELF.note#2"],
    });

    expect(shelf.log).toBe("ba");
    expect(switchesAfter(played.steps, [])).toEqual(["1 both>SHELF.note"]);
    expect(traceOf(played.steps, "orders")).toEqual([
      "1 both>SHELF.note#2 (held: both>SHELF.note)",
      "2 both>SHELF.note",
    ]);
  });

  it("waits for work on another thread before it says nothing moves", async () => {
    const bytes = new Uint8Array(50_000_000);
    const state = { hashed: false };
    const hash = async (): Promise<void> => {
      await crypto.subtle.digest("SHA-256", bytes);
      state.hashed = true;
    };
    const hashed = hash();

    await quiet(() => 0);

    expect(state.hashed).toBe(true);
    await hashed;
  });

  it("takes no work done at once for work on another thread", () => {
    randomBytes(8);

    expect(hasThreadPoolWork()).toBe(false);
  });

  it("lets time pass only once nothing else can run", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const late = Promise.withResolvers<string>();
    setTimeout(() => {
      late.resolve("late");
    }, 60_000);

    await expect(pumped(late.promise)).resolves.toEqual({ value: "late" });
    await expect(
      pumped(Promise.withResolvers<void>().promise),
    ).resolves.toBeNull();
  });
});

describe("scenarioProblems", () => {
  it("refuses a law with no authority, an unknown law and an order of one operation", () => {
    const subject = scenario({ a: noting("a") });
    const [law] = subject.laws;

    expect(
      scenarioProblems({
        ...subject,
        laws: law === undefined ? [] : [law, { ...law, authority: " " }],
        sabotages: [
          { name: "x", mode: "orders", laws: ["no-such"], apply: vi.fn() },
        ],
      }),
    ).toEqual([
      "law `it-counts` is declared twice",
      "law `it-counts` names no authority",
      "sabotage `x` breaks unknown law `no-such`",
      "an order takes at least two operations",
    ]);
  });
});

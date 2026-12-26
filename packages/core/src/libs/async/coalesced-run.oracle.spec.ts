import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Action =
  | { kind: "request"; turns: number; asksAgain: boolean }
  | { kind: "finish"; turns: number; fails: boolean };

type History = readonly Action[];

const LAWS: Law[] = [
  {
    id: "one-run-at-a-time",
    statement: "the work never runs twice at once, whenever a request comes",
    authority:
      'ADR-0097: "One run goes at a time"; ADR-0071: "one scan runs at a time per task"',
  },
  {
    id: "a-request-is-served-by-the-next-run",
    statement:
      "a request is answered by the first run that starts once it was made, never by one already under way, and not before that run ends",
    authority:
      'coalesced-run.spec.ts: "answers a request made while the work runs only once the next run is done"; ADR-0097: "a trigger during a run asks for one more run"',
  },
  {
    id: "no-run-nobody-asked-for",
    statement:
      "every run answers at least one request, so any number of requests made during a run ask for one more",
    authority:
      'ADR-0097: "a trigger during a run asks for one more run, never more"',
  },
  {
    id: "a-failure-goes-to-its-own-callers",
    statement:
      "a request fails if and only if the run that served it failed, and the requests made meanwhile still run",
    authority:
      'coalesced-run.spec.ts: "gives a failed run\'s error to its own callers only, and still runs what was asked meanwhile"',
  },
];

const LIMITS =
  "The gaps between two actions are 0 to 8 microtasks. Work that never ends is out of reach.";

const MAX_TURNS = 8;
const SETTLED_TURNS = 40;

const turns = fc.nat(MAX_TURNS);

const histories: fc.Arbitrary<History> = fc.array(
  fc.oneof(
    fc.record({
      kind: fc.constant("request" as const),
      turns,
      asksAgain: fc.boolean(),
    }),
    fc.record({
      kind: fc.constant("finish" as const),
      turns,
      fails: fc.boolean(),
    }),
  ),
  { maxLength: 12 },
);

async function pass(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) {
    await Promise.resolve();
  }
}

function requestsOf(history: History): number {
  return history.reduce(
    (total, action) =>
      action.kind === "request" ? total + (action.asksAgain ? 2 : 1) : total,
    0,
  );
}

function model(history: History): Observation[] {
  return [
    { checkpoint: "most-at-once", value: requestsOf(history) === 0 ? 0 : 1 },
    { checkpoint: "answered", value: requestsOf(history) },
    { checkpoint: "served-by-another-run", value: [] },
    { checkpoint: "wrong-outcome", value: [] },
    { checkpoint: "runs-for-nobody", value: 0 },
  ];
}

interface Run {
  startedAt: number;
  endedAt: number | null;
  failed: boolean;
  gate: PromiseWithResolvers<boolean>;
}

interface Answer {
  askedAt: number;
  answeredAt: number;
  failed: boolean;
}

interface Coalescing {
  run: () => Promise<void>;
}

class Bench {
  public readonly runs: Run[] = [];
  public readonly answers: Answer[] = [];
  public mostAtOnce = 0;
  private atOnce = 0;
  private time = 0;
  private readonly subject: Coalescing;

  public constructor(build: (work: () => Promise<void>) => Coalescing) {
    this.subject = build(() => this.work());
  }

  public async request(asksAgain: boolean): Promise<void> {
    const askedAt = this.tick();
    let failed = false;
    try {
      await this.subject.run();
    } catch {
      failed = true;
    }
    this.answers.push({ askedAt, answeredAt: this.tick(), failed });
    if (asksAgain) {
      await this.request(false);
    }
  }

  public finish(fails: boolean): boolean {
    const run = this.runs.find((candidate) => candidate.endedAt === null);
    run?.gate.resolve(fails);
    return run !== undefined;
  }

  public servingRunOf({ askedAt }: Answer): Run | null {
    return this.runs.find((run) => run.startedAt > askedAt) ?? null;
  }

  private async work(): Promise<void> {
    const run: Run = {
      startedAt: this.tick(),
      endedAt: null,
      failed: false,
      gate: Promise.withResolvers<boolean>(),
    };
    this.runs.push(run);
    this.atOnce += 1;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.atOnce);
    run.failed = await run.gate.promise;
    run.endedAt = this.tick();
    this.atOnce -= 1;
    if (run.failed) {
      throw new Error("the work failed");
    }
  }

  private tick(): number {
    this.time += 1;
    return this.time;
  }
}

function driverWith(
  build: (work: () => Promise<void>) => Coalescing,
): Driver<History> {
  return async (history, observe) => {
    const bench = new Bench(build);
    for (const action of history) {
      if (action.kind === "request") {
        void bench.request(action.asksAgain);
      } else {
        bench.finish(action.fails);
      }
      await pass(action.turns);
    }
    await pass(SETTLED_TURNS);
    while (bench.finish(false)) {
      await pass(SETTLED_TURNS);
    }
    const { runs, answers } = bench;
    const serving = answers.map((answer) => ({
      answer,
      run: bench.servingRunOf(answer),
    }));
    observe("most-at-once", bench.mostAtOnce);
    observe("answered", answers.length);
    observe(
      "served-by-another-run",
      serving.filter(
        ({ answer, run }) =>
          run?.endedAt == null || run.endedAt > answer.answeredAt,
      ),
    );
    observe(
      "wrong-outcome",
      serving.filter(({ answer, run }) => run?.failed !== answer.failed),
    );
    observe(
      "runs-for-nobody",
      runs.filter((run) => !serving.some((served) => served.run === run))
        .length,
    );
  };
}

class RunsEachRequest implements Coalescing {
  public constructor(private readonly work: () => Promise<void>) {}

  public run(): Promise<void> {
    return this.work();
  }
}

class JoinsTheRunUnderWay implements Coalescing {
  private running: Promise<void> | null = null;

  public constructor(private readonly work: () => Promise<void>) {}

  public run(): Promise<void> {
    this.running ??= this.work().finally(() => {
      this.running = null;
    });
    return this.running;
  }
}

class QueuesEachRequest implements Coalescing {
  private last: Promise<void> = Promise.resolve();

  public constructor(private readonly work: () => Promise<void>) {}

  public run(): Promise<void> {
    this.last = this.last.catch(() => undefined).then(() => this.work());
    return this.last;
  }
}

class HidesFailures implements Coalescing {
  private readonly inner: CoalescedRun;

  public constructor(work: () => Promise<void>) {
    this.inner = new CoalescedRun(work);
  }

  public run(): Promise<void> {
    return this.inner.run().catch(() => undefined);
  }
}

function statesOf(history: History): string[] {
  const states: string[] = [];
  if (history.length === 0) states.push("nothing asked");
  if (history.some((action) => action.kind === "finish" && action.fails)) {
    states.push("a failed run");
  }
  if (
    history.some(
      (action, index) =>
        action.kind === "request" && history[index + 1]?.kind === "request",
    )
  ) {
    states.push("requests in a row");
  }
  if (history.some((action) => action.kind === "request" && action.asksAgain)) {
    states.push("a caller that asks again once answered");
  }
  if (
    history.some(
      (action, index) =>
        action.kind === "finish" &&
        action.turns < MAX_TURNS &&
        history[index + 1]?.kind === "request",
    )
  ) {
    states.push("a request as a run ends");
  }
  return states.length === 0 ? ["other"] : states;
}

const ORACLE: Oracle<History> = {
  name: "coalesced run",
  owns: ["packages/core/src/libs/async/coalesced-run.ts"],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    "most-at-once": "one-run-at-a-time",
    answered: "a-request-is-served-by-the-next-run",
    "served-by-another-run": "a-request-is-served-by-the-next-run",
    "wrong-outcome": "a-failure-goes-to-its-own-callers",
    "runs-for-nobody": "no-run-nobody-asked-for",
  },
  histories,
  constructed: {
    "a caller that asks again while another waits": [
      { kind: "request", turns: 0, asksAgain: true },
      { kind: "request", turns: 0, asksAgain: false },
      { kind: "finish", turns: 8, fails: false },
    ],
    "a run that fails with a request waiting": [
      { kind: "request", turns: 0, asksAgain: false },
      { kind: "request", turns: 0, asksAgain: false },
      { kind: "finish", turns: 8, fails: true },
    ],
    "nothing at all": [],
  },
  model,
  driver: driverWith((work) => new CoalescedRun(work)),
  reach: {
    states: [
      "nothing asked",
      "a failed run",
      "requests in a row",
      "a caller that asks again once answered",
      "a request as a run ends",
      "other",
    ],
    classify: statesOf,
  },
  calibrations: [
    {
      name: "that runs each request at once",
      laws: ["one-run-at-a-time"],
      driver: driverWith((work) => new RunsEachRequest(work)),
    },
    {
      name: "that joins the run under way",
      laws: ["a-request-is-served-by-the-next-run"],
      driver: driverWith((work) => new JoinsTheRunUnderWay(work)),
    },
    {
      name: "that queues a run for each request",
      laws: ["no-run-nobody-asked-for"],
      driver: driverWith((work) => new QueuesEachRequest(work)),
    },
    {
      name: "that hides failures",
      laws: ["a-failure-goes-to-its-own-callers"],
      driver: driverWith((work) => new HidesFailures(work)),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Action>(ORACLE, {
  starts: { "nothing asked": null },
  actions: {
    request: { kind: "request", turns: 0, asksAgain: false },
    "request, then wait": { kind: "request", turns: 8, asksAgain: false },
    "request and ask again": { kind: "request", turns: 0, asksAgain: true },
    finish: { kind: "finish", turns: 0, fails: false },
    "finish, 1 turn": { kind: "finish", turns: 1, fails: false },
    "finish, 2 turns": { kind: "finish", turns: 2, fails: false },
    "finish, 3 turns": { kind: "finish", turns: 3, fails: false },
    "finish, 5 turns": { kind: "finish", turns: 5, fails: false },
    "finish, then wait": { kind: "finish", turns: 8, fails: false },
    fail: { kind: "finish", turns: 0, fails: true },
    "fail, 2 turns": { kind: "finish", turns: 2, fails: true },
    "fail, 4 turns": { kind: "finish", turns: 4, fails: true },
    "fail, then wait": { kind: "finish", turns: 8, fails: true },
  },
  history: ({ actions }) => actions,
  admissible: null,
  state: null,
});

import { isDeepStrictEqual } from "node:util";

import {
  knownLawsOf,
  seedCommand,
  shown,
  specOf,
  writeReport,
} from "@repo/core/test-utils/oracle-report";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

export interface Law {
  id: string;
  statement: string;
  authority: string;
}

export interface Observation {
  checkpoint: string;
  value: unknown;
}

export type Observe = (checkpoint: string, value: unknown) => void;

export type Driver<History> = (
  history: History,
  observe: Observe,
) => void | Promise<void>;

export interface Calibration<History> {
  name: string;
  laws: readonly string[];
  driver: Driver<History>;
}

export interface Reach<History> {
  states: readonly string[];
  classify: (history: History) => readonly string[];
}

export interface Oracle<History> {
  name: string;
  owns: readonly string[];
  laws: readonly Law[];
  limits: string;
  checkpoints: Readonly<Record<string, string>>;
  histories: fc.Arbitrary<History>;
  constructed: Readonly<Record<string, History>>;
  model: (history: History) => Observation[];
  driver: Driver<History>;
  reach: Reach<History>;
  calibrations: readonly Calibration<History>[];
}

export interface Violation {
  law: Law;
  checkpoint: string;
  index: number;
  expected: unknown;
  observed: unknown;
}

export interface Traces {
  expected: readonly Observation[];
  observed: readonly Observation[];
}

interface Campaign {
  seed: number;
  numRuns: number;
}

const DEFAULT_SEED = 20_261_221;
const DEFAULT_RUNS = 300;
const SEED_RANGE = 2 ** 31;

function campaign(defaultRuns: number): Campaign {
  const seed = process.env.VERDIKT_ORACLE_SEED ?? String(DEFAULT_SEED);
  const runs = Number(process.env.VERDIKT_ORACLE_RUNS ?? defaultRuns);
  return {
    seed:
      seed === "random" ? Math.floor(Math.random() * SEED_RANGE) : Number(seed),
    numRuns: Number.isInteger(runs) && runs > 0 ? runs : defaultRuns,
  };
}

export async function traceOf<History>(
  driver: Driver<History>,
  history: History,
): Promise<Observation[]> {
  const trace: Observation[] = [];
  try {
    await driver(history, (checkpoint, value) => {
      trace.push({ checkpoint, value: structuredClone(value) });
    });
  } catch (error) {
    trace.push({
      checkpoint: "threw",
      value: error instanceof Error ? error.message : String(error),
    });
  }
  return trace;
}

export type ActionOf<
  Action extends { kind: string },
  Kind extends string,
> = Extract<Action, { kind: Kind }>;

export type Handlers<Action extends { kind: string }, Subject, Result> = {
  [Kind in Action["kind"]]: (
    subject: Subject,
    action: ActionOf<Action, Kind>,
  ) => Result;
};

export function dispatch<
  Action extends { kind: string },
  Subject,
  Result,
  Kind extends Action["kind"],
>(
  handlers: Handlers<Action, Subject, Result>,
  { subject, action }: { subject: Subject; action: ActionOf<Action, Kind> },
): Result {
  const handler: (subject: Subject, action: ActionOf<Action, Kind>) => Result =
    handlers[action.kind];
  return handler(subject, action);
}

const ANY_ENDING = "*";

function lawIdOf<History>(
  { checkpoints }: Oracle<History>,
  checkpoint: string,
): string | null {
  if (Object.hasOwn(checkpoints, checkpoint)) {
    return checkpoints[checkpoint] ?? null;
  }
  const pattern = Object.keys(checkpoints)
    .filter(
      (key) =>
        key.endsWith(ANY_ENDING) && checkpoint.startsWith(key.slice(0, -1)),
    )
    .toSorted((a, b) => b.length - a.length)[0];
  return pattern === undefined ? null : (checkpoints[pattern] ?? null);
}

function lawOf<History>(oracle: Oracle<History>, checkpoint: string): Law {
  const id = lawIdOf(oracle, checkpoint);
  return (
    oracle.laws.find((law) => law.id === id) ?? {
      id: "no-unexpected-observation",
      statement: `the code records nothing at \`${checkpoint}\` that the model does not expect`,
      authority: "the oracle",
    }
  );
}

export function check<History>(
  oracle: Oracle<History>,
  { expected, observed }: Traces,
): Violation | null {
  const length = Math.max(expected.length, observed.length);
  for (let index = 0; index < length; index += 1) {
    const want = expected[index];
    const got = observed[index];
    if (
      want !== undefined &&
      got !== undefined &&
      isDeepStrictEqual(want, got)
    ) {
      continue;
    }
    const checkpoint = want?.checkpoint ?? got?.checkpoint ?? "end";
    return {
      law: lawOf(oracle, checkpoint),
      checkpoint,
      index,
      expected: want ?? "nothing more",
      observed: got ?? "nothing more",
    };
  }
  return null;
}

export function registryProblems<History>(oracle: Oracle<History>): string[] {
  const ids = oracle.laws.map((law) => law.id);
  const mapped = new Set(Object.values(oracle.checkpoints));
  return [
    ...ids
      .filter((id, index) => ids.indexOf(id) !== index)
      .map((id) => `law \`${id}\` is declared twice`),
    ...oracle.laws
      .filter((law) => law.authority.trim() === "")
      .map((law) => `law \`${law.id}\` names no authority`),
    ...Object.entries(oracle.checkpoints)
      .filter(([, id]) => !ids.includes(id))
      .map(
        ([checkpoint, id]) =>
          `checkpoint \`${checkpoint}\` answers to unknown law \`${id}\``,
      ),
    ...ids
      .filter((id) => !mapped.has(id))
      .map((id) => `law \`${id}\` has no checkpoint, so nothing can break it`),
  ];
}

interface Failure<History> {
  history: History;
  violation: Violation;
}

const VANISHED: Violation = {
  law: {
    id: "same-history-same-observations",
    statement: "a history that broke a law breaks it again when replayed",
    authority: "the oracle",
  },
  checkpoint: "replay",
  index: 0,
  expected: "the violation the campaign met",
  observed: "no violation: the driver keeps state between histories or races",
};

export async function firstFailure<History>(
  oracle: Oracle<History>,
  {
    driver,
    seed,
    numRuns,
    isKnown = () => false,
  }: Campaign & {
    driver: Driver<History>;
    isKnown?: (violation: Violation) => boolean;
  },
): Promise<Failure<History> | null> {
  const violationOf = async (history: History): Promise<Violation | null> =>
    check(oracle, {
      expected: oracle.model(history),
      observed: await traceOf(driver, history),
    });
  const shrunk: { history: History | null } = { history: null };
  try {
    await fc.assert(
      fc.asyncProperty(oracle.histories, async (history) => {
        const violation = await violationOf(history);
        return violation === null || isKnown(violation);
      }),
      {
        seed,
        numRuns,
        examples: Object.values(oracle.constructed).map(
          (history): [History] => [history],
        ),
        plugins: [
          () => ({
            onAllRunsComplete: (details: fc.RunDetails<[History]>) => {
              if (details.failed && details.counterexample !== null) {
                [shrunk.history] = details.counterexample;
              }
            },
          }),
        ],
      },
    );
  } catch (error) {
    if (shrunk.history === null) throw error;
  }
  if (shrunk.history === null) return null;
  const violation = await violationOf(shrunk.history);
  return {
    history: shrunk.history,
    violation: violation ?? VANISHED,
  };
}

function describeFailure<History>(
  failure: Failure<History>,
  replay: string,
): string {
  const { violation } = failure;
  return [
    `Law \`${violation.law.id}\` is broken at checkpoint \`${violation.checkpoint}\` (observation ${String(violation.index)}).`,
    `  Law: ${violation.law.statement}`,
    `  Authority: ${violation.law.authority}`,
    `  Expected: ${shown(violation.expected)}`,
    `  Observed: ${shown(violation.observed)}`,
    `  Shrunk history: ${shown(failure.history)}`,
    `  Replay, from the package: ${replay}`,
  ].join("\n");
}

function kindsIn(history: string): string[] {
  const kinds = [...history.matchAll(/\bkind: '([^']+)'/gu)].map(
    ([, kind]) => kind ?? "",
  );
  return kinds.length > 0 ? kinds : [history.replaceAll(/\s+/gu, " ").trim()];
}

function failureReport<History>(
  { history, violation }: Failure<History>,
  replay: string,
): Record<string, unknown> {
  return {
    law: violation.law,
    checkpoint: violation.checkpoint,
    observation: violation.index,
    expected: shown(violation.expected),
    observed: shown(violation.observed),
    start: null,
    actions: kindsIn(shown(history)),
    history: shown(history),
    replay,
  };
}

async function sampledFailure<History>(
  oracle: Oracle<History>,
  { seed, numRuns, spec }: Campaign & { spec: string },
): Promise<string | null> {
  const met = new Map(knownLawsOf(process.env).map((law) => [law, 0]));
  const failure = await firstFailure(oracle, {
    driver: oracle.driver,
    seed,
    numRuns,
    isKnown: ({ law }) => {
      const times = met.get(law.id);
      if (times === undefined) return false;
      met.set(law.id, times + 1);
      return true;
    },
  });
  const replay = seedCommand(
    { seed, runs: numRuns, laws: [...met.keys()] },
    spec,
  );
  const reportDir = process.env.VERDIKT_ORACLE_REPORT_DIR;
  if (reportDir !== undefined) {
    await writeReport(reportDir, {
      oracle: oracle.name,
      kind: "random",
      spec,
      owns: oracle.owns,
      seed,
      runs: numRuns,
      status: failure === null ? "passed" : "failed",
      known: [...met].map(([law, times]) => ({ law, met: times })),
      failure: failure === null ? null : failureReport(failure, replay),
    });
  }
  return failure === null ? null : describeFailure(failure, replay);
}

export function oracleSuite<History>(
  oracle: Oracle<History>,
  { runs = DEFAULT_RUNS }: { runs?: number } = {},
): void {
  const { seed, numRuns } = campaign(runs);

  describe(`oracle: ${oracle.name}`, () => {
    it("names a law with an authority for every checkpoint", () => {
      expect(registryProblems(oracle)).toEqual([]);
    });

    it(`holds its laws over ${String(numRuns)} generated histories (seed ${String(seed)})`, async ({
      task,
    }) => {
      const spec = await specOf(task);

      expect(await sampledFailure(oracle, { seed, numRuns, spec })).toBeNull();
    });

    it.each(Object.entries(oracle.constructed))(
      "enters a state it declares with the constructed history %s",
      (_name, history) => {
        expect(
          oracle.reach
            .classify(history)
            .filter((state) => !oracle.reach.states.includes(state)),
        ).toEqual([]);
        expect(oracle.reach.classify(history)).not.toEqual([]);
      },
    );

    it("reaches every declared state", async () => {
      const sampled = await fc.sample(oracle.histories, { seed, numRuns });
      const entered = new Set(
        [...sampled, ...Object.values(oracle.constructed)].flatMap((history) =>
          oracle.reach.classify(history),
        ),
      );

      expect(
        oracle.reach.states.filter((state) => !entered.has(state)),
      ).toEqual([]);
    });

    it.each(oracle.calibrations)(
      "rejects the calibration $name",
      async (calibration) => {
        const failure = await firstFailure(oracle, {
          driver: calibration.driver,
          seed,
          numRuns,
        });

        expect(calibration.laws).toContain(failure?.violation.law.id);
      },
    );
  });
}

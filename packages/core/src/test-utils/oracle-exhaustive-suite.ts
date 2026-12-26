import type { Oracle, Violation } from "@repo/core/test-utils/oracle";
import {
  type Exhaustive,
  type ExhaustiveFailure,
  type Exploration,
  explore,
  type Limits,
  sequenceOf,
  violationOf,
} from "@repo/core/test-utils/oracle-exhaustive";
import {
  isAskedSuite,
  knownFailuresOf,
  now,
  type Replay,
  replayCommand,
  shown,
  specOf,
  writeReport,
} from "@repo/core/test-utils/oracle-report";
import { describe, expect, it } from "vitest";
import { z } from "zod";

interface ExhaustiveRun {
  limits: Limits;
  prunes: boolean;
  reportDir: string | null;
  replay: Replay | null;
}

const DEFAULT_MILLISECONDS = 60_000;
const NO_TIMEOUT = 0;
const CALIBRATION_LIMITS: Limits = {
  depth: 4,
  histories: 20_000,
  milliseconds: null,
};

const replaySchema = z.object({
  oracle: z.string(),
  start: z.string(),
  actions: z.array(z.string()),
});

const limitSchema = z.coerce
  .number()
  .int()
  .positive()
  .optional()
  .transform((value) => value ?? null);

const envSchema = z.object({
  VERDIKT_ORACLE_EXHAUSTIVE: z.literal("1").optional(),
  VERDIKT_ORACLE_DEPTH: limitSchema,
  VERDIKT_ORACLE_HISTORIES: limitSchema,
  VERDIKT_ORACLE_SECONDS: limitSchema,
  VERDIKT_ORACLE_PRUNING: z.enum(["on", "off"]).default("on"),
  VERDIKT_ORACLE_REPORT_DIR: z.string().min(1).optional(),
  VERDIKT_ORACLE_REPLAY: z
    .string()
    .transform((text): unknown => JSON.parse(text))
    .pipe(replaySchema)
    .optional(),
});

export function exhaustiveRunOf(
  env: Readonly<Record<string, string | undefined>>,
): ExhaustiveRun | null {
  if (
    env.VERDIKT_ORACLE_EXHAUSTIVE === undefined &&
    env.VERDIKT_ORACLE_REPLAY === undefined
  ) {
    return null;
  }
  const asked = envSchema.parse(env);
  const limits: Limits = {
    depth: asked.VERDIKT_ORACLE_DEPTH,
    histories: asked.VERDIKT_ORACLE_HISTORIES,
    milliseconds:
      asked.VERDIKT_ORACLE_SECONDS === null
        ? null
        : asked.VERDIKT_ORACLE_SECONDS * 1000,
  };
  const isUnlimited = Object.values(limits).every((limit) => limit === null);
  return {
    limits: isUnlimited
      ? { ...limits, milliseconds: DEFAULT_MILLISECONDS }
      : limits,
    prunes: asked.VERDIKT_ORACLE_PRUNING === "on",
    reportDir: asked.VERDIKT_ORACLE_REPORT_DIR ?? null,
    replay: asked.VERDIKT_ORACLE_REPLAY ?? null,
  };
}

function describeViolation(violation: Violation): string {
  return [
    `Law \`${violation.law.id}\` is broken at checkpoint \`${violation.checkpoint}\` (observation ${String(violation.index)}).`,
    `  Law: ${violation.law.statement}`,
    `  Authority: ${violation.law.authority}`,
    `  Expected: ${shown(violation.expected)}`,
    `  Observed: ${shown(violation.observed)}`,
  ].join("\n");
}

interface Described<History, Start, Action> {
  oracle: Oracle<History>;
  exhaustive: Exhaustive<History, Start, Action>;
}

interface Named {
  oracle: string;
  spec: string;
}

function describeFailure<History, Start, Action>(
  { violation, start, actions, replays }: ExhaustiveFailure,
  {
    oracle,
    exhaustive,
    spec,
  }: Described<History, Start, Action> & { spec: string },
): string {
  const played = sequenceOf(exhaustive, { start, actions });
  return [
    describeViolation(violation),
    `  Start "${start}": ${shown(played.start)}`,
    `  Shortest sequence, ${String(actions.length)} actions:`,
    ...actions.map(
      (name, index) =>
        `    ${String(index + 1)}. ${name}: ${shown(played.actions[index])}`,
    ),
    `  Replayed alone: broken ${String(replays.broken)} times out of ${String(replays.run)}`,
    `  Replay, from the package: ${replayCommand({ oracle: oracle.name, start, actions }, spec)}`,
  ].join("\n");
}

function failureReport(
  { violation, start, actions, replays }: ExhaustiveFailure,
  { oracle, spec }: Named,
): Record<string, unknown> {
  return {
    law: violation.law,
    checkpoint: violation.checkpoint,
    observation: violation.index,
    expected: shown(violation.expected),
    observed: shown(violation.observed),
    start,
    actions,
    replays,
    replay: replayCommand({ oracle, start, actions }, spec),
  };
}

function summaryOf(result: Exploration): string {
  return [
    `completed depth ${String(result.completedDepth ?? "none")}, stopped by: ${result.stoppedBy ?? "nothing"}, pruning ${result.pruning ? "on" : "off"}`,
    ...result.depths.map(
      ({ depth, histories, pruned, milliseconds }) =>
        `  depth ${String(depth)}: ${String(histories)} histories, ${String(pruned)} pruned, ${String(Math.round(milliseconds))} ms`,
    ),
    ...(result.cut === null
      ? []
      : [
          `  depth ${String(result.cut.depth)} NOT covered: cut after ${String(result.cut.histories)} histories`,
        ]),
  ].join("\n");
}

function replaySuite<History, Start, Action>(
  { oracle, exhaustive }: Described<History, Start, Action>,
  replay: Replay,
): void {
  describe(`exhaustive oracle: ${oracle.name}`, () => {
    it("holds its laws over the replayed sequence", async () => {
      const { violation } = await violationOf(
        { oracle, driver: oracle.driver },
        exhaustive.history(sequenceOf(exhaustive, replay)),
      );

      expect(
        violation === null ? null : describeViolation(violation),
      ).toBeNull();
    });
  });
}

function campaignSuite<History, Start, Action>(
  { oracle, exhaustive }: Described<History, Start, Action>,
  { limits, prunes, reportDir }: ExhaustiveRun,
): void {
  const reportOn = async (result: Exploration, spec: string): Promise<void> => {
    if (reportDir === null) return;
    const { failure } = result;
    await writeReport(reportDir, {
      oracle: oracle.name,
      spec,
      owns: oracle.owns,
      limits,
      starts: Object.keys(exhaustive.starts).length,
      actions: Object.keys(exhaustive.actions).length,
      ...result,
      maxRssBytes: process.resourceUsage().maxRSS * 1024,
      failure:
        failure === null
          ? null
          : failureReport(failure, { oracle: oracle.name, spec }),
    });
  };

  describe(`exhaustive oracle: ${oracle.name}`, () => {
    it(
      "holds its laws over every sequence, the shortest first",
      { timeout: NO_TIMEOUT },
      async ({ task }) => {
        const spec = await specOf(task);
        const result = await explore(
          { oracle, driver: oracle.driver, exhaustive },
          {
            limits,
            prunes,
            known: await knownFailuresOf(oracle.name),
            now,
            onDepth: (soFar) => reportOn(soFar, spec),
          },
        );
        await reportOn(result, spec);
        const failure =
          result.failure === null
            ? null
            : describeFailure(result.failure, { oracle, exhaustive, spec });
        console.info(
          [`${oracle.name}: ${summaryOf(result)}`, failure ?? ""].join("\n"),
        );

        expect(failure).toBeNull();
      },
    );

    it.for(oracle.calibrations)(
      "finds the calibration $name by the same sequence with and without pruning",
      { timeout: NO_TIMEOUT },
      async ({ driver, laws }, { skip }) => {
        const found = async (isPruning: boolean): Promise<Exploration> => {
          const result = await explore(
            { oracle, driver, exhaustive },
            {
              limits: CALIBRATION_LIMITS,
              prunes: isPruning,
              now,
              onDepth: () => Promise.resolve(),
            },
          );
          if (result.stoppedBy === "histories") {
            skip(`cut after ${String(result.histories)} histories`);
          }
          return result;
        };
        const pruned = await found(true);
        const whole = await found(false);

        expect(laws).toContain(whole.failure?.violation.law.id);
        expect(pruned.failure?.actions).toEqual(whole.failure?.actions);
      },
    );
  });
}

export function exhaustiveSuite<History, Start, Action>(
  oracle: Oracle<History>,
  exhaustive: Exhaustive<History, Start, Action>,
): void {
  const run = exhaustiveRunOf(process.env);
  if (run === null || !isAskedSuite("exhaustiveSuite")) return;
  if (run.replay === null) campaignSuite({ oracle, exhaustive }, run);
  else if (run.replay.oracle === oracle.name) {
    replaySuite({ oracle, exhaustive }, run.replay);
  }
}

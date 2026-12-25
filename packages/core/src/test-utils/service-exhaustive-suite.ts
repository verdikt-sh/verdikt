import type { Limits } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveRunOf } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  isAskedSuite,
  now,
  replayCommand,
  specOf,
  writeReport,
} from "@repo/core/test-utils/oracle-report";
import {
  exploreService,
  type ServiceExploration,
  type ServiceFailure,
  traceOf,
} from "@repo/core/test-utils/service-exhaustive";
import {
  ENGINE_LAWS,
  type Mode,
  type Sabotage,
  ServicePlayer,
  type ServiceScenario,
} from "@repo/core/test-utils/service-player";
import { describe, expect, it } from "vitest";

const NO_TIMEOUT = 0;
const MODES: Readonly<Record<Mode, string>> = {
  faults: "a fault at every port call",
  orders: "every order of overlapping operations",
};
const SABOTAGE_LIMITS: Limits = {
  depth: 2,
  histories: 2000,
  milliseconds: null,
};

interface Named {
  scenario: string;
  mode: Mode;
  spec: string;
}

export function scenarioProblems<World, Seen>({
  laws,
  operations,
  modes,
  sabotages,
}: ServiceScenario<World, Seen>): string[] {
  const ids = [...laws, ...ENGINE_LAWS].map(({ id }) => id);
  return [
    ...ids
      .filter((id, index) => ids.indexOf(id) !== index)
      .map((id) => `law \`${id}\` is declared twice`),
    ...laws
      .filter(({ authority }) => authority.trim() === "")
      .map(({ id }) => `law \`${id}\` names no authority`),
    ...sabotages.flatMap(({ name, laws: broken }) =>
      broken
        .filter((id) => !ids.includes(id))
        .map((id) => `sabotage \`${name}\` breaks unknown law \`${id}\``),
    ),
    ...(modes.includes("orders") && Object.keys(operations).length < 2
      ? ["an order takes at least two operations"]
      : []),
  ];
}

function describeFailure(
  {
    law,
    offence,
    plan,
    outcomes,
    trace,
    met,
    otherPlans,
    replays,
  }: ServiceFailure,
  { scenario, mode, spec }: Named,
): string {
  return [
    `Law \`${law.id}\` is broken, met ${String(met)} times.`,
    `  Law: ${law.statement}`,
    `  Authority: ${law.authority}`,
    `  Offence: ${offence}`,
    `  Outcomes: ${JSON.stringify(outcomes)}`,
    `  Plan: ${plan.length === 0 ? "the default order, no fault" : plan.join(" | ")}`,
    `  Replayed alone: broken ${String(replays.broken)} times out of ${String(replays.run)}`,
    `  Replay, from the package: ${replayCommand({ oracle: scenario, start: mode, actions: plan }, spec)}`,
    ...(otherPlans.length === 0
      ? []
      : ["  Also met by:", ...otherPlans.map((other) => `    ${other}`)]),
    "  Calls:",
    ...trace.map((line) => `    ${line}`),
  ].join("\n");
}

export function summaryOf(result: ServiceExploration): string {
  const covered = result.coveredEverything
    ? "EVERYTHING covered"
    : "NOT everything covered";
  return [
    `${covered}, stopped by: ${result.stoppedBy ?? "nothing"}, ${String(result.calls)} port calls in the plain run, ${String(result.histories)} runs, ${String(result.failures.length)} distinct failures, ${String(result.notRepeatable.length)} runs not repeatable`,
    ...result.depths.map(
      ({ depth, histories, milliseconds }) =>
        `  ${String(depth)} changes: ${String(histories)} runs, ${String(Math.round(milliseconds))} ms`,
    ),
    ...(result.cut === null
      ? []
      : [
          `  ${String(result.cut.depth)} changes NOT covered: cut after ${String(result.cut.histories)} runs`,
        ]),
  ].join("\n");
}

function reportOf<World, Seen>(
  { owns, laws, limits, operations }: ServiceScenario<World, Seen>,
  {
    named,
    result,
    uncontrolled,
    asked,
  }: {
    named: Named;
    result: ServiceExploration;
    uncontrolled: readonly string[];
    asked: Limits;
  },
): Readonly<Record<string, unknown>> & { oracle: string } {
  const failures = result.failures.map((failure) => ({
    ...failure,
    start: named.mode,
    actions: failure.plan,
    replay: replayCommand(
      { oracle: named.scenario, start: named.mode, actions: failure.plan },
      named.spec,
    ),
  }));
  return {
    oracle: `${named.scenario}: ${named.mode}`,
    kind: "service",
    mode: named.mode,
    spec: named.spec,
    owns,
    limits: asked,
    outOfReach: limits,
    laws: laws.map(({ id }) => id),
    operations: Object.keys(operations),
    ...result,
    uncontrolled,
    maxRssBytes: process.resourceUsage().maxRSS * 1024,
    failures,
    failure: failures[0] ?? null,
  };
}

function campaign<World, Seen>(
  scenario: ServiceScenario<World, Seen>,
  {
    mode,
    limits,
    reportDir,
  }: { mode: Mode; limits: Limits; reportDir: string | null },
): void {
  it(
    `holds its laws over ${MODES[mode]}, the fewest changes first`,
    { timeout: NO_TIMEOUT },
    async ({ task }) => {
      const named = { scenario: scenario.name, mode, spec: await specOf(task) };
      const player = new ServicePlayer(scenario, { mode, sabotage: null });
      const reportOn = async (result: ServiceExploration): Promise<void> => {
        if (reportDir === null) return;
        const { uncontrolled } = player;
        await writeReport(
          reportDir,
          reportOf(scenario, { named, result, uncontrolled, asked: limits }),
        );
      };
      const result = await exploreService(player, {
        limits,
        stopsAtLaws: [],
        now,
        onDepth: reportOn,
      });
      await reportOn(result);
      const failures = result.failures.map((failure) =>
        describeFailure(failure, named),
      );
      console.info(
        [
          `${scenario.name}, ${mode}: ${summaryOf(result)}`,
          `  not controlled: ${player.uncontrolled.join(", ") || "none"}`,
          ...failures,
        ].join("\n"),
      );

      expect(failures).toEqual([]);
    },
  );
}

function rediscovery<World, Seen>(
  scenario: ServiceScenario<World, Seen>,
  sabotage: Sabotage<World>,
): void {
  it(
    `finds by itself what breaks with ${sabotage.name}`,
    { timeout: NO_TIMEOUT },
    async ({ skip }) => {
      const { mode, laws } = sabotage;
      const player = new ServicePlayer(scenario, { mode, sabotage });
      const result = await exploreService(player, {
        limits: SABOTAGE_LIMITS,
        stopsAtLaws: laws,
        now,
        onDepth: () => Promise.resolve(),
      });
      const found = result.failures.find(({ law }) => laws.includes(law.id));
      console.info(
        `${scenario.name}, ${sabotage.name}: law ${found?.law.id ?? "none"} broken after ${String(result.histories)} runs, by ${found?.plan.join(" | ") ?? "nothing"}`,
      );

      if (found === undefined && result.stoppedBy === "histories") {
        skip(`cut after ${String(result.histories)} runs`);
      }
      expect(found?.replays.broken).toBe(found?.replays.run);
      expect(laws).toContain(found?.law.id);
    },
  );
}

function replayed<World, Seen>(
  scenario: ServiceScenario<World, Seen>,
  { mode, plan }: { mode: Mode; plan: readonly string[] },
): void {
  it("holds its laws over the replayed plan", async () => {
    const player = new ServicePlayer(scenario, { mode, sabotage: null });
    const { law, offence, outcomes, steps, repeatable } =
      await player.play(plan);
    console.info(
      [
        `${scenario.name}, ${mode}: ${JSON.stringify(outcomes)}`,
        ...traceOf(steps, mode),
      ].join("\n"),
    );

    expect(repeatable).toBe(true);
    expect(law === null ? null : { law, offence }).toBeNull();
  });
}

function modeOf(start: string): Mode {
  if (start === "faults" || start === "orders") return start;
  throw new Error(`A service scenario plays faults or orders, not "${start}"`);
}

function askedOf<World, Seen>(
  scenario: ServiceScenario<World, Seen>,
  {
    replay,
    limits,
    reportDir,
  }: NonNullable<ReturnType<typeof exhaustiveRunOf>>,
): void {
  if (replay !== null) {
    replayed(scenario, { mode: modeOf(replay.start), plan: replay.actions });
    return;
  }
  for (const mode of scenario.modes) {
    campaign(scenario, { mode, limits, reportDir });
  }
  for (const sabotage of scenario.sabotages) rediscovery(scenario, sabotage);
}

export function serviceSuite<World, Seen>(
  scenario: ServiceScenario<World, Seen>,
): void {
  describe(`service scenario: ${scenario.name}`, () => {
    it("names a law with an authority for everything it checks", () => {
      expect(scenarioProblems(scenario)).toEqual([]);
    });
  });
  const run = exhaustiveRunOf(process.env);
  if (run === null || !isAskedSuite("serviceSuite")) return;
  if (run.replay !== null && run.replay.oracle !== scenario.name) return;
  describe(`exhaustive oracle: ${scenario.name}`, () => {
    askedOf(scenario, run);
  });
}

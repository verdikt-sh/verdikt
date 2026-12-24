import { inspect } from "node:util";

import type { Law } from "@repo/core/test-utils/oracle";
import { PortCalls } from "@repo/core/test-utils/port-calls";
import {
  type DecreedAnswer,
  faultsAfter,
  type FailuresOf,
  type PlayedFaults,
  playFaults,
} from "@repo/core/test-utils/port-faults";
import {
  type Ending,
  outcomeOf,
  playOrder,
  pumped,
  pumpedOrThrow,
  RUNNING,
  type Step,
  switchesAfter,
} from "@repo/core/test-utils/port-orders";
import { vi } from "vitest";

export type Mode = "faults" | "orders";

export interface ServiceLaw<Seen> extends Law {
  offence: (seen: Seen) => unknown;
}

export type Outcomes = Readonly<Record<string, string>>;

export interface PlayedScenario {
  mode: Mode;
  outcomes: Outcomes;
  stopped: boolean;
  answers: readonly DecreedAnswer[];
  startAgain: () => Promise<void>;
}

export interface Sabotage<World> {
  name: string;
  mode: Mode;
  laws: readonly string[];
  apply: (world: World) => void;
}

export interface ServiceScenario<World, Seen> {
  name: string;
  owns: readonly string[];
  laws: readonly ServiceLaw<Seen>[];
  limits: string;
  modes: readonly Mode[];
  open: () => Promise<World>;
  control: (ports: PortCalls, world: World) => void;
  operations: Readonly<Record<string, (world: World) => Promise<unknown>>>;
  failures: FailuresOf;
  stops: boolean;
  observe: (world: World, played: PlayedScenario) => Promise<Seen>;
  close: (world: World) => Promise<void>;
  sabotages: readonly Sabotage<World>[];
}

export interface PlayedPlan {
  law: Law | null;
  offence: string;
  outcomes: Outcomes;
  steps: readonly Step[];
  repeatable: boolean;
}

const ENGINE = "the engine of the exhaustive service tests";
const MAX_LEARNING = 50;
const FAKED_TIMERS = [
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
] as const;

const EVERY_OPERATION_ENDS: Law = {
  id: "every-operation-ends",
  statement:
    "an operation ends, done or refused, once every call of a port was answered",
  authority: ENGINE,
};

const NO_REJECTION_IS_UNHANDLED: Law = {
  id: "no-rejection-is-unhandled",
  statement: "no rejection is left unhandled, since one stops the host",
  authority: "packages/host/src/main.ts, `unhandledRejection`",
};

const THE_HOST_STILL_ANSWERS: Law = {
  id: "the-host-still-answers",
  statement: "the host still answers once the scenario is over",
  authority: ENGINE,
};

export const ENGINE_LAWS: readonly Law[] = [
  EVERY_OPERATION_ENDS,
  NO_REJECTION_IS_UNHANDLED,
  THE_HOST_STILL_ANSWERS,
];

function isStuck(ending: Ending): boolean {
  return ending === "never ended" || ending === "too many steps";
}

async function whileWatchingRejections<Result>(
  work: () => Promise<Result>,
): Promise<{ result: Result; unhandled: unknown[] }> {
  const unhandled: unknown[] = [];
  const others = process.listeners("unhandledRejection");
  const listen = (reason: unknown): void => {
    unhandled.push(reason);
  };
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", listen);
  try {
    return { result: await work(), unhandled };
  } finally {
    process.off("unhandledRejection", listen);
    for (const other of others) process.on("unhandledRejection", other);
  }
}

export class ServicePlayer<World, Seen> {
  public readonly mode: Mode;
  readonly #ports = new PortCalls();
  readonly #scenario: ServiceScenario<World, Seen>;
  readonly #sabotage: Sabotage<World> | null;

  public constructor(
    scenario: ServiceScenario<World, Seen>,
    { mode, sabotage }: { mode: Mode; sabotage: Sabotage<World> | null },
  ) {
    this.#scenario = scenario;
    this.mode = mode;
    this.#sabotage = sabotage;
  }

  public get uncontrolled(): string[] {
    return this.#ports.uncontrolled;
  }

  public async play(plan: readonly string[]): Promise<PlayedPlan> {
    for (let turn = 0; turn < MAX_LEARNING; turn += 1) {
      const { result, unhandled } = await whileWatchingRejections(() =>
        this.#inAFreshHost(plan),
      );
      if (this.#ports.learnedMethods) continue;
      return unhandled.length > 0 && result.law === null
        ? {
            ...result,
            law: NO_REJECTION_IS_UNHANDLED,
            offence: inspect(unhandled.map(String)),
          }
        : result;
    }
    throw new Error("Each run met a port method no run had met before");
  }

  public nextOf(played: PlayedPlan, plan: readonly string[]): string[] {
    return this.mode === "orders"
      ? switchesAfter(played.steps, plan)
      : faultsAfter(played.steps, plan);
  }

  async #inAFreshHost(plan: readonly string[]): Promise<PlayedPlan> {
    vi.useFakeTimers({ toFake: [...FAKED_TIMERS] });
    const restore = this.#ports.controlDatabases();
    try {
      const world = await pumpedOrThrow(this.#scenario.open());
      try {
        this.#sabotage?.apply(world);
        this.#scenario.control(this.#ports, world);
        return await this.#judged(world, plan);
      } finally {
        this.#ports.start();
        await pumped(outcomeOf(() => this.#scenario.close(world)));
      }
    } finally {
      restore();
      vi.useRealTimers();
    }
  }

  async #judged(world: World, plan: readonly string[]): Promise<PlayedPlan> {
    const { ending, steps, outcomes, stopped, answers } = await this.#run(
      world,
      plan,
    );
    const played: PlayedPlan = {
      outcomes,
      steps,
      repeatable: ending !== "not repeatable",
      law: null,
      offence: "",
    };
    if (!played.repeatable || this.#ports.learnedMethods) return played;
    if (isStuck(ending)) {
      const running = Object.keys(outcomes).filter(
        (name) => outcomes[name] === RUNNING,
      );
      return {
        ...played,
        law: EVERY_OPERATION_ENDS,
        offence: `${ending}: ${running.join(", ")}`,
      };
    }
    const seen = await this.#seen(world, { outcomes, stopped, answers });
    if ("problem" in seen) {
      return { ...played, law: THE_HOST_STILL_ANSWERS, offence: seen.problem };
    }
    for (const { offence, ...law } of this.#scenario.laws) {
      const found = offence(seen.value);
      if (found !== null) {
        return { ...played, law, offence: inspect(found, { depth: 6 }) };
      }
    }
    return played;
  }

  async #seen(
    world: World,
    played: Pick<PlayedScenario, "outcomes" | "stopped" | "answers">,
  ): Promise<{ value: Seen } | { problem: string }> {
    try {
      const seen = await pumped(
        this.#scenario.observe(world, {
          ...played,
          mode: this.mode,
          startAgain: async () => {
            if (played.stopped) await this.#ports.closeDatabases();
            vi.clearAllTimers();
            this.#ports.start();
          },
        }),
      );
      return seen ?? { problem: "never answered" };
    } catch (error) {
      return { problem: inspect(error, { depth: 2 }) };
    }
  }

  async #run(world: World, plan: readonly string[]): Promise<PlayedFaults> {
    const operations = Object.fromEntries(
      Object.entries(this.#scenario.operations).map(([name, work]) => [
        name,
        () => work(world),
      ]),
    );
    if (this.mode === "orders") {
      const played = await playOrder(this.#ports, { operations, plan });
      return { ...played, stopped: false, answers: [] };
    }
    const { failures, stops } = this.#scenario;
    return playFaults(this.#ports, { operations, plan, failures, stops });
  }
}

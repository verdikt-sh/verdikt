import { PortRangeAggregate } from "@repo/core/modules/port/domain/port-range/port-range.aggregate";
import { PortRangeDomainService } from "@repo/core/modules/port/domain/services/port-range/port-range.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Action {
  kind: "claim" | "release";
  task: number;
}

interface History {
  held: number;
  actions: readonly Action[];
}

const LOWEST = 4300;
const HIGHEST = 32_750;
const SIZE = 10;
const RANGES = 2846;
const TASKS = 3;
const AT = new Date("2026-11-14T10:00:00.000Z");

const EVERY_ACTION: Action[] = Array.from({ length: TASKS }, (_, task) => [
  { kind: "claim" as const, task },
  { kind: "release" as const, task },
]).flat();

function heldBefore(held: number): number[] {
  return Array.from({ length: held }, (_, index) => LOWEST + index * SIZE);
}

interface Played {
  observations: Observation[];
  states: string[];
}

function play({ held, actions }: History): Played {
  const isFree = Array.from({ length: RANGES }, (_, index) => index >= held);
  const rangeOf = new Map<number, number>();
  const observations: Observation[] = [];
  const states: string[] = [];
  for (const { kind, task } of actions) {
    const own = rangeOf.get(task);
    if (kind === "release") {
      if (own !== undefined) isFree[own] = true;
      rangeOf.delete(task);
      states.push("released");
      continue;
    }
    const index = own ?? isFree.indexOf(true);
    if (index === -1) {
      observations.push({ checkpoint: "none free", value: null });
      states.push("none free");
      continue;
    }
    isFree[index] = false;
    rangeOf.set(task, index);
    const base = LOWEST + index * SIZE;
    observations.push({
      checkpoint: own === undefined ? "claimed" : "claimed again",
      value: { task: String(task), base, last: base + SIZE - 1 },
    });
    if (own !== undefined) states.push("claimed again");
    else states.push(base === HIGHEST ? "claimed the last" : "claimed");
  }
  return { observations, states };
}

type LowestFree = (taken: readonly number[]) => number | null;

function driverWith(lowestFree: LowestFree): Driver<History> {
  return ({ held, actions }, observe) => {
    const others = heldBefore(held);
    const ranges = new Map<number, PortRangeAggregate>();
    for (const { kind, task } of actions) {
      if (kind === "release") {
        ranges.delete(task);
        continue;
      }
      const own = ranges.get(task);
      const base =
        own?.base ??
        lowestFree([
          ...others,
          ...[...ranges.values()].map(({ base: taken }) => taken),
        ]);
      if (base === null) {
        observe("none free", null);
        continue;
      }
      const range =
        own ?? PortRangeAggregate.claim({ taskId: String(task), base, at: AT });
      ranges.set(task, range);
      observe(own === undefined ? "claimed" : "claimed again", {
        task: range.taskId,
        base: range.base,
        last: range.base + range.size - 1,
      });
    }
  };
}

const service = new PortRangeDomainService();

const ORACLE: Oracle<History> = {
  name: "port ranges",
  owns: [
    "packages/core/src/modules/port/domain/services/port-range/port-range.domain-service.ts",
    "packages/core/src/modules/port/domain/port-range/port-range.aggregate.ts",
  ],
  laws: [
    {
      id: "the-lowest-free-range",
      statement:
        "a task claims the ten ports from the lowest base no task holds, from 4300 by steps of 10, a range given back included",
      authority:
        'ADR-0045: "A task\'s range is the lowest free base from 4300 to 32750, by steps of 10"; port GLOSSARY: "The ten network ports in a row that belong to one task, from its base port up, and to no other task", "its range is given back for the next task to take"',
    },
    {
      id: "the-same-range-every-time",
      statement: "a task that holds a range is given the same one again",
      authority:
        'ADR-0045: "The range is stored per task and the same one comes back at every claim"',
    },
    {
      id: "none-past-32750",
      statement: "no range is given once every base up to 32750 is taken",
      authority:
        'ADR-0045: "below the ephemeral ports macOS and Linux hand out", "When every base is taken, the claim fails with `PORT.NONE_FREE`", "2,846 ranges"',
    },
  ],
  limits:
    "One app alone: two Verdikt apps on one device give the same ranges, which issue #300 leaves open. The transaction and the table are the repository's specs.",
  checkpoints: {
    claimed: "the-lowest-free-range",
    "claimed again": "the-same-range-every-time",
    "none free": "none-past-32750",
  },
  histories: fc.record({
    held: fc.constantFrom(0, 1, RANGES - 2, RANGES - 1, RANGES),
    actions: fc.array(fc.constantFrom(...EVERY_ACTION), { maxLength: 12 }),
  }),
  constructed: {
    "a range given back between two others": {
      held: 0,
      actions: [
        { kind: "claim", task: 0 },
        { kind: "claim", task: 1 },
        { kind: "release", task: 0 },
        { kind: "claim", task: 2 },
        { kind: "claim", task: 0 },
      ],
    },
    "the last range, then none": {
      held: RANGES - 1,
      actions: [
        { kind: "claim", task: 0 },
        { kind: "claim", task: 1 },
        { kind: "release", task: 0 },
        { kind: "claim", task: 1 },
      ],
    },
  },
  model: (history) => play(history).observations,
  driver: driverWith((taken) => service.lowestFree(taken)),
  reach: {
    states: [
      "claimed",
      "claimed again",
      "claimed the last",
      "released",
      "none free",
    ],
    classify: (history) => play(history).states,
  },
  calibrations: [
    {
      name: "the next range after the highest taken",
      laws: ["the-lowest-free-range", "none-past-32750"],
      driver: driverWith((taken) => Math.max(LOWEST - SIZE, ...taken) + SIZE),
    },
    {
      name: "a base taken by two tasks",
      laws: ["the-lowest-free-range"],
      driver: driverWith((taken) => service.lowestFree(taken.slice(0, -1))),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, number, Action>(ORACLE, {
  starts: {
    "no range taken": 0,
    "all but two taken": RANGES - 2,
    "every range taken": RANGES,
  },
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [
      `${action.kind} ${String(action.task)}`,
      action,
    ]),
  ),
  history: ({ start, actions }) => ({ held: start, actions }),
  admissible: null,
  state: null,
});

import type {
  LoadMinuteFigures,
  LoadSample,
} from "@repo/core/modules/load/domain/load.types";
import { LoadRollUpDomainService } from "@repo/core/modules/load/domain/services/load-roll-up/load-roll-up.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Action extends LoadSample {
  minute: number;
}

interface History {
  samples: readonly Action[];
}

const MINUTES = 3;
const CPU = [0, 25, 100];
const MEMORY = [1, 4];
const PERCENT = 100;

const EVERY_ACTION: Action[] = Array.from(
  { length: MINUTES },
  (_, minute) => minute,
).flatMap((minute) =>
  CPU.flatMap((cpu) =>
    MEMORY.map((memoryBytes) => ({ minute, cpu, memoryBytes })),
  ),
);

function middleOf(values: readonly number[]): number {
  const rest = [...values];
  while (rest.length > 2) {
    rest.splice(rest.indexOf(Math.max(...rest)), 1);
    rest.splice(rest.indexOf(Math.min(...rest)), 1);
  }
  const [first = 0, second = first] = rest;
  return (first + second) / 2;
}

function minutesOf({ samples }: History): LoadSample[][] {
  return Array.from({ length: MINUTES }, (_, index) =>
    samples
      .filter(({ minute }) => minute === index)
      .map(({ cpu, memoryBytes }) => ({ cpu, memoryBytes })),
  ).filter((minute) => minute.length > 0);
}

function minuteOf(samples: readonly LoadSample[]): LoadMinuteFigures {
  const cpu = samples.map((sample) => sample.cpu);
  const memory = samples.map((sample) => sample.memoryBytes);
  return {
    samples: samples.length,
    cpuMedian: middleOf(cpu),
    cpuPeak: Math.max(...cpu),
    memoryMedian: Math.round(middleOf(memory)),
    memoryPeak: Math.max(...memory),
  };
}

function hourOf(minutes: readonly LoadMinuteFigures[]): object {
  return {
    minutes: minutes.length,
    cpuMedian: middleOf(minutes.map((minute) => minute.cpuMedian)),
    cpuPeak: Math.max(...minutes.map((minute) => minute.cpuPeak)),
    memoryMedian: Math.round(
      middleOf(minutes.map((minute) => minute.memoryMedian)),
    ),
    memoryPeak: Math.max(...minutes.map((minute) => minute.memoryPeak)),
  };
}

function weighed(
  [one, other]: readonly [LoadMinuteFigures, LoadMinuteFigures],
  figure: "cpuMedian" | "memoryMedian",
): number {
  const total = one[figure] * one.samples + other[figure] * other.samples;
  return total / (one.samples + other.samples);
}

function bothOf(
  parts: readonly [LoadMinuteFigures, LoadMinuteFigures],
): object {
  const [one, other] = parts;
  return {
    samples: one.samples + other.samples,
    cpuMedian: weighed(parts, "cpuMedian"),
    cpuPeak: Math.max(one.cpuPeak, other.cpuPeak),
    memoryMedian: Math.round(weighed(parts, "memoryMedian")),
    memoryPeak: Math.max(one.memoryPeak, other.memoryPeak),
  };
}

function sharesOf({ cpu, memoryBytes }: LoadSample): object {
  return {
    used: (cpu / memoryBytes) * PERCENT,
    firstSeen: 0,
    backwards: 0,
    noTime: 0,
  };
}

function model(history: History): Observation[] {
  const minutes = minutesOf(history).map((samples) => minuteOf(samples));
  const [first, second] = minutes;
  return [
    ...history.samples.map((sample) => ({
      checkpoint: "share",
      value: sharesOf(sample),
    })),
    { checkpoint: "minutes", value: minutes },
    ...(minutes.length === 0
      ? []
      : [{ checkpoint: "hour", value: hourOf(minutes) }]),
    ...(first === undefined || second === undefined
      ? []
      : [
          { checkpoint: "merged", value: bothOf([first, second]) },
          { checkpoint: "merged", value: bothOf([second, first]) },
        ]),
  ];
}

type RollUps = Pick<
  LoadRollUpDomainService,
  "cpuShare" | "merge" | "minuteOf" | "rollUp"
>;

const service = new LoadRollUpDomainService();

const REAL: RollUps = {
  cpuShare: (input) => service.cpuShare(input),
  merge: (written, more) => service.merge(written, more),
  minuteOf: (samples) => service.minuteOf(samples),
  rollUp: (minutes) => service.rollUp(minutes),
};

const BEFORE = { cpuNs: 1000 };

function driverWith(rollUps: RollUps): Driver<History> {
  return (history, observe) => {
    for (const { cpu, memoryBytes: wallNs } of history.samples) {
      const current = { cpuNs: BEFORE.cpuNs + cpu };
      observe("share", {
        used: rollUps.cpuShare({ previous: BEFORE, current, wallNs }),
        firstSeen: rollUps.cpuShare({ previous: null, current, wallNs }),
        backwards: rollUps.cpuShare({
          previous: { cpuNs: current.cpuNs + 1 },
          current,
          wallNs,
        }),
        noTime: rollUps.cpuShare({ previous: BEFORE, current, wallNs: 0 }),
      });
    }
    const minutes = minutesOf(history).map((samples) =>
      rollUps.minuteOf(samples),
    );
    observe("minutes", minutes);
    if (minutes.length > 0) observe("hour", rollUps.rollUp(minutes));
    const [first, second] = minutes;
    if (first === undefined || second === undefined) return;
    observe("merged", rollUps.merge(first, second));
    observe("merged", rollUps.merge(second, first));
  };
}

const ORACLE: Oracle<History> = {
  name: "load roll-up",
  owns: [
    "packages/core/src/modules/load/domain/services/load-roll-up/load-roll-up.domain-service.ts",
  ],
  laws: [
    {
      id: "a-share-of-one-core",
      statement:
        "a CPU share is the CPU time used over the wall time, in percent of one core, and 0 the first time a process is seen, when its count went backwards or when no time passed",
      authority:
        'docs/load-history.md: "A CPU share is a share of one core, so a task busy on four cores reads 400"; load-roll-up.spec "is 0 the first time the process is seen", "is 0 when its CPU counter went backwards", "is 0 when no wall time passed"',
    },
    {
      id: "a-minute-is-typical-and-highest",
      statement:
        "a load minute counts its samples and holds the median and the highest of their CPU and memory, whatever their order",
      authority:
        'load GLOSSARY "Load minute": "its typical and highest CPU share and memory, and how many Samples it had"; docs/load-history.md: "the median CPU share of the samples"',
    },
    {
      id: "an-hour-is-the-median-of-its-minutes",
      statement:
        "a roll-up counts its minutes and holds the median of their medians and the highest of their peaks",
      authority:
        'ADR-0170: "the median of their medians and the highest peak"; docs/load-history.md: "the median of the hour\'s minute medians, not the median of every sample"',
    },
    {
      id: "a-minute-in-two-parts-adds-up",
      statement:
        "two parts of one minute add their counts, keep the higher peaks and weigh each median by its samples, whichever was written first",
      authority:
        'ADR-0170: "the counts add up, the peaks keep the higher one and the medians weigh by their samples"',
    },
  ],
  limits:
    "Figures are never negative and a minute or an hour with nothing in it is never made, as the sampler and the history service call them.",
  checkpoints: {
    share: "a-share-of-one-core",
    minutes: "a-minute-is-typical-and-highest",
    hour: "an-hour-is-the-median-of-its-minutes",
    merged: "a-minute-in-two-parts-adds-up",
  },
  histories: fc.record({
    samples: fc.array(
      fc.record({
        minute: fc.nat(MINUTES - 1),
        cpu: fc.nat(1600),
        memoryBytes: fc.integer({ min: 1, max: 2 ** 34 }),
      }),
      { maxLength: 18 },
    ),
  }),
  constructed: { "every chosen sample": { samples: EVERY_ACTION } },
  model,
  driver: driverWith(REAL),
  reach: {
    states: ["no minute", "one minute", "two minutes", "three minutes"],
    classify: (history) => [
      ["no minute", "one minute", "two minutes", "three minutes"][
        minutesOf(history).length
      ] ?? "too many",
    ],
  },
  calibrations: [
    {
      name: "a minute whose second part replaces the first",
      laws: ["a-minute-in-two-parts-adds-up"],
      driver: driverWith({ ...REAL, merge: (_written, more) => more }),
    },
    {
      name: "a median taken from samples in the order they came",
      laws: ["a-minute-is-typical-and-highest"],
      driver: driverWith({
        ...REAL,
        minuteOf: (samples) => ({
          ...service.minuteOf(samples),
          cpuMedian: samples[Math.floor(samples.length / 2)]?.cpu ?? 0,
        }),
      }),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Action>(ORACLE, {
  starts: { "no sample": null },
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [JSON.stringify(action), action]),
  ),
  history: ({ actions }) => ({ samples: actions }),
  admissible: null,
  state: null,
});

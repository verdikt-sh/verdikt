import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { CONTAINER_PORT } from "@repo/core/modules/load/adapters/container/container.port";
import { PROCESS_USAGE_PORT } from "@repo/core/modules/load/adapters/process-usage/process-usage.port";
import { LOAD_MINUTE_REPOSITORY } from "@repo/core/modules/load/database/load-minute/load-minute.repository.port";
import { ROLL_UP_REPOSITORY } from "@repo/core/modules/load/database/roll-up/roll-up.repository.port";
import type {
  LoadMinuteFigures,
  LoadSample,
  RollUpFigures,
} from "@repo/core/modules/load/domain/load.types";
import { LoadGroupDomainService } from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import { LoadRollUpDomainService } from "@repo/core/modules/load/domain/services/load-roll-up/load-roll-up.domain-service";
import {
  LOAD_RETENTION,
  LOAD_TIMINGS,
} from "@repo/core/modules/load/load.config";
import { LoadAnnotationService } from "@repo/core/modules/load/services/load-annotation/load-annotation.service";
import { LoadContextService } from "@repo/core/modules/load/services/load-context/load-context.service";
import { LoadHistoryService } from "@repo/core/modules/load/services/load-history/load-history.service";
import { LoadSamplerService } from "@repo/core/modules/load/services/load-sampler/load-sampler.service";
import { UnsentLoadService } from "@repo/core/modules/load/services/unsent-load/unsent-load.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  bootLoad,
  LOAD_APP_ROOT,
  type LoadBed,
} from "@repo/core/test-utils/load-testing";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Observe,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";
import { sql } from "kysely";
import { afterAll } from "vitest";

const PROCESSES = ["app", "session", "script", "other-task"] as const;

type ProcessName = (typeof PROCESSES)[number];

interface Load {
  cpu: number;
  memory: number;
}

type Loads = Record<ProcessName, Load | null>;

type Refused = "minute" | "hour";

type Action =
  | { kind: "tick"; after: number; loads: Loads }
  | { kind: "flush"; after: number; refuses: Refused | null }
  | { kind: "setBack"; by: number }
  | { kind: "quit" }
  | { kind: "crash" };

interface History {
  actions: Action[];
}

const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const LATEST_KEPT_MS = 30 * SECOND_MS;
const NS_PER_PERCENT_MS = 10_000;
const START = Date.parse("2026-05-04T08:59:30.000Z");
const STARTED_AT_SECONDS = 1000;
const RUNS = 60;

const TASK = "task-1";
const OTHER_TASK = "task-2";
const REPO = "repo-1";
const SESSION = "session-1";

const PIDS: Record<ProcessName, number> = {
  app: LOAD_APP_ROOT,
  session: 201,
  script: 202,
  "other-task": 203,
};

const GROUPS: Record<ProcessName, readonly string[]> = {
  app: ["app//all"],
  session: [`task/${TASK}/session`, `task/${TASK}/all`, `repo/${REPO}/all`],
  script: [`task/${TASK}/script`, `task/${TASK}/all`, `repo/${REPO}/all`],
  "other-task": [
    `task/${OTHER_TASK}/script`,
    `task/${OTHER_TASK}/all`,
    `repo/${REPO}/all`,
  ],
};

const LAWS: Law[] = [
  {
    id: "a-minute-holds-each-of-its-samples-once",
    statement:
      "a written minute counts every sample of its group once, however many flushes, failures or lives wrote it; its peaks are those of its samples, and its medians those of its samples, weighed by their counts when it was written in parts",
    authority:
      'ADR-0170: "added to rather than replaced: the counts add up, the peaks keep the higher one and the medians weigh by their samples", "a tick that comes more than three periods after the last [...] is dropped", "A task\'s all row is the sum of its parts, a repo\'s the sum of its tasks"',
  },
  {
    id: "an-ended-hour-is-rolled-up-from-all-its-minutes",
    statement:
      "each ended hour that has minutes gets one roll-up per group, counting its minutes, with the median of their medians and the highest of their peaks",
    authority:
      'ADR-0170: "When an hour ends the service makes the roll-up of each group\'s minutes of that hour, the median of their medians and the highest peak"; docs/load-history.md, load_hour: "one row per ended hour and group"',
  },
  {
    id: "a-refused-write-is-told-and-tried-again",
    statement:
      "a flush fails when the table refuses what it writes, and the next flush writes it",
    authority:
      'ADR-0170: "A minute the table refused goes back to the sampler, so the next flush writes it"',
  },
];

const LIMITS =
  "Four processes in five kinds of group, without containers. The clock goes back by two minutes at most, and a sample that such a step puts in an hour already rolled up stays out of its roll-up. Trimming by age, a clock set a day ahead and then right, and a tick under way during a flush are left to the service spec.";

const load = fc.option(
  fc.record({
    cpu: fc.integer({ min: 0, max: 400 }),
    memory: fc.integer({ min: 0, max: 1000 }),
  }),
  { freq: 4, nil: null },
);

const after = fc.oneof(
  {
    weight: 8,
    arbitrary: fc.constantFrom(SECOND_MS, 10_000, 10_000, 10_000, 20_000),
  },
  {
    weight: 2,
    arbitrary: fc.constantFrom(0, LATEST_KEPT_MS, LATEST_KEPT_MS + 1),
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom(MINUTE_MS, 10 * MINUTE_MS, HOUR_MS, 2 * DAY_MS),
  },
);

const histories: fc.Arbitrary<History> = fc.record({
  actions: fc.array(
    fc.oneof(
      {
        weight: 12,
        arbitrary: fc.record({
          kind: fc.constant("tick" as const),
          after,
          loads: fc.record({
            app: load,
            session: load,
            script: load,
            "other-task": load,
          }),
        }),
      },
      {
        weight: 6,
        arbitrary: fc.record({
          kind: fc.constant("flush" as const),
          after,
          refuses: fc.constantFrom<Refused | null>(
            null,
            null,
            null,
            "minute",
            "hour",
          ),
        }),
      },
      {
        weight: 1,
        arbitrary: fc.record({
          kind: fc.constant("setBack" as const),
          by: fc.constantFrom(5 * SECOND_MS, 2 * MINUTE_MS),
        }),
      },
      {
        weight: 2,
        arbitrary: fc.constantFrom<Action>({ kind: "quit" }, { kind: "crash" }),
      },
    ),
    { minLength: 1, maxLength: 30 },
  ),
});

interface Part {
  closed: boolean;
  samples: LoadSample[];
}

type Minutes = Map<string, Part[]>;

interface Figures extends Omit<LoadMinuteFigures, "samples"> {
  count: number;
}

interface Model {
  now: number;
  lastTick: number | null;
  seen: Set<ProcessName>;
  held: Minutes;
  written: Minutes;
  hours: Map<string, Figures>;
  rolledUpAt: number | null;
  observations: Observation[];
  states: Set<string>;
}

function middleOf(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const low = sorted[Math.ceil(sorted.length / 2) - 1] ?? Number.NaN;
  const high = sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
  return sorted.length % 2 === 1 ? low : (low + high) / 2;
}

function highestOf(values: readonly number[]): number {
  return Math.max(...values);
}

function partsOf(minutes: Minutes): Minutes {
  return new Map(
    [...minutes].map(([key, parts]) => [
      key,
      parts.map(({ closed, samples }) => ({ closed, samples: [...samples] })),
    ]),
  );
}

function closeBefore(minutes: Minutes, before: number): void {
  for (const [key, parts] of minutes) {
    if (Number(key.slice(0, key.indexOf("/"))) >= before) continue;
    for (const part of parts) part.closed = true;
  }
}

function minuteFigures(parts: readonly Part[]): Figures {
  const all = parts.flatMap(({ samples }) => samples);
  let count = 0;
  let cpuMedian = 0;
  let memoryMedian = 0;
  for (const { samples } of parts) {
    const total = count + samples.length;
    const cpu = middleOf(samples.map((sample) => sample.cpu));
    const memory = Math.round(
      middleOf(samples.map((sample) => sample.memoryBytes)),
    );
    cpuMedian = (cpuMedian * count + cpu * samples.length) / total;
    memoryMedian = Math.round(
      (memoryMedian * count + memory * samples.length) / total,
    );
    count = total;
  }
  return {
    count,
    cpuMedian,
    cpuPeak: highestOf(all.map(({ cpu }) => cpu)),
    memoryMedian,
    memoryPeak: highestOf(all.map(({ memoryBytes }) => memoryBytes)),
  };
}

function hourFigures(minutes: readonly Figures[]): Figures {
  return {
    count: minutes.length,
    cpuMedian: middleOf(minutes.map(({ cpuMedian }) => cpuMedian)),
    cpuPeak: highestOf(minutes.map(({ cpuPeak }) => cpuPeak)),
    memoryMedian: Math.round(
      middleOf(minutes.map(({ memoryMedian }) => memoryMedian)),
    ),
    memoryPeak: highestOf(minutes.map(({ memoryPeak }) => memoryPeak)),
  };
}

function rounded(figures: Figures): Figures {
  return {
    ...figures,
    cpuMedian: Number(figures.cpuMedian.toFixed(6)),
    cpuPeak: Number(figures.cpuPeak.toFixed(6)),
  };
}

function shown(rows: ReadonlyMap<string, Figures>): [string, Figures][] {
  return [...rows]
    .map(([key, figures]): [string, Figures] => [key, rounded(figures)])
    .toSorted(([a], [b]) => (a < b ? -1 : 1));
}

function startOf(at: number, unit: number): number {
  return Math.floor(at / unit) * unit;
}

function hasUnclosed(minutes: Minutes): boolean {
  return [...minutes.values()].flat().some(({ closed }) => !closed);
}

function writeHeld(model: Model, before: number): void {
  for (const [key, parts] of model.held) {
    if (parts.length > 1) model.states.add("a minute written in parts");
    if (model.written.has(key) && parts.some(({ closed }) => !closed)) {
      model.states.add("a minute written again");
    }
  }
  closeBefore(model.held, before);
  model.written = partsOf(model.held);
}

function endedHours(model: Model): Map<string, Figures> {
  const current = startOf(model.now, HOUR_MS);
  const rolled = new Set(
    [...model.hours.keys()].map((key) => key.slice(0, key.indexOf("/"))),
  );
  const minutes = new Map<string, Figures[]>();
  for (const [key, parts] of model.written) {
    const slash = key.indexOf("/");
    const hour = startOf(Number(key.slice(0, slash)), HOUR_MS);
    if (hour >= current || rolled.has(String(hour))) continue;
    const id = `${String(hour)}${key.slice(slash)}`;
    minutes.set(id, [...(minutes.get(id) ?? []), minuteFigures(parts)]);
  }
  return new Map(
    [...minutes].map(([key, figures]) => [key, hourFigures(figures)]),
  );
}

function modelFlush(model: Model, refuses: Refused | null): boolean {
  if (refuses === "minute" && hasUnclosed(model.held)) {
    model.states.add("a refused minute");
    return false;
  }
  writeHeld(model, startOf(model.now, MINUTE_MS));
  const hour = startOf(model.now, HOUR_MS);
  if (model.rolledUpAt === hour) return true;
  const ended = endedHours(model);
  if (refuses === "hour" && ended.size > 0) {
    model.states.add("a refused roll-up");
    return false;
  }
  if (ended.size > 0) model.states.add("an hour rolled up");
  if (new Set([...ended.keys()].map((key) => key.split("/", 1)[0])).size > 1) {
    model.states.add("several hours rolled up at once");
  }
  for (const [key, figures] of ended) model.hours.set(key, figures);
  model.rolledUpAt = hour;
  return true;
}

function endLife(model: Model): void {
  model.held = partsOf(model.written);
  closeBefore(model.held, Number.POSITIVE_INFINITY);
  model.lastTick = null;
  model.seen = new Set();
  model.rolledUpAt = null;
}

function observeTables(model: Model): void {
  model.observations.push(
    {
      checkpoint: "minutes",
      value: shown(
        new Map(
          [...model.written].map(([key, parts]) => [key, minuteFigures(parts)]),
        ),
      ),
    },
    { checkpoint: "hours", value: shown(model.hours) },
  );
}

function modelTick(model: Model, loads: Loads): void {
  const wall = model.lastTick === null ? null : model.now - model.lastTick;
  const isKept = wall !== null && wall > 0 && wall <= LATEST_KEPT_MS;
  if (wall !== null && !isKept) {
    model.states.add(wall > 0 ? "a tick too late" : "a tick at no later time");
  }
  const sums = new Map<string, LoadSample>();
  const present = PROCESSES.flatMap((name) => {
    const given = loads[name];
    return given === null ? [] : [{ name, given }];
  });
  for (const { name, given } of present) {
    if (!model.seen.has(name)) model.states.add("a process just seen");
    for (const group of GROUPS[name]) {
      const sum = sums.get(group) ?? { cpu: 0, memoryBytes: 0 };
      sums.set(group, {
        cpu: sum.cpu + (model.seen.has(name) ? given.cpu : 0),
        memoryBytes: sum.memoryBytes + given.memory,
      });
    }
  }
  model.seen = new Set(present.map(({ name }) => name));
  model.lastTick = model.now;
  if (!isKept) return;
  const minute = startOf(model.now, MINUTE_MS);
  for (const [group, sample] of sums) {
    const key = `${String(minute)}/${group}`;
    const parts = model.held.get(key) ?? [];
    const last = parts.at(-1);
    if (last === undefined || last.closed) {
      parts.push({ closed: false, samples: [sample] });
    } else {
      last.samples.push(sample);
    }
    model.held.set(key, parts);
  }
}

const MODEL: Handlers<Action, Model, void> = {
  tick: (model, action) => {
    model.now += action.after;
    modelTick(model, action.loads);
  },
  flush: (model, action) => {
    model.now += action.after;
    model.observations.push({
      checkpoint: "flush",
      value: modelFlush(model, action.refuses),
    });
    observeTables(model);
  },
  setBack: (model, { by }) => {
    model.states.add("a clock set back");
    model.now -= by;
  },
  quit: (model) => {
    if (hasUnclosed(model.held)) model.states.add("quit with samples held");
    writeHeld(model, Number.POSITIVE_INFINITY);
    endLife(model);
    observeTables(model);
  },
  crash: (model) => {
    model.states.add("a crash");
    endLife(model);
    observeTables(model);
  },
};

function simulate({ actions }: History): Model {
  const model: Model = {
    now: START,
    lastTick: null,
    seen: new Set(),
    held: new Map(),
    written: new Map(),
    hours: new Map(),
    rolledUpAt: null,
    observations: [],
    states: new Set(),
  };
  for (const action of actions) {
    dispatch(MODEL, { subject: model, action });
  }
  return model;
}

interface Life {
  sampler: LoadSamplerService;
  history: LoadHistoryService;
}

interface World {
  bed: LoadBed;
  rollUps: LoadRollUpDomainService;
  life: Life;
  cpu: Map<ProcessName, number>;
  lastTick: number;
  observe: Observe;
}

let booting: Promise<LoadBed> | null = null;

afterAll(async () => {
  await (await booting)?.module.close();
});

function live(bed: LoadBed, rollUps: LoadRollUpDomainService): Life {
  const { module } = bed;
  const annotations = module.get(LoadAnnotationService);
  const context = module.get(LoadContextService);
  const clock = module.get(ClockService);
  const logger = module.get(LoggingService);
  const sampler = new LoadSamplerService(
    module.get(ProcessService),
    module.get(PROCESS_USAGE_PORT),
    module.get(CONTAINER_PORT),
    annotations,
    context,
    module.get(LoadGroupDomainService),
    rollUps,
    clock,
    logger,
    module.get(LOAD_TIMINGS),
  );
  const history = new LoadHistoryService(
    module.get(LOAD_MINUTE_REPOSITORY),
    module.get(ROLL_UP_REPOSITORY),
    sampler,
    rollUps,
    context,
    annotations,
    module.get(DeviceStorageService),
    module.get(UnsentLoadService),
    clock,
    logger,
    module.get(LOAD_TIMINGS),
    module.get(LOAD_RETENTION),
  );
  return { sampler, history };
}

async function bootBed(): Promise<LoadBed> {
  const bed = await bootLoad();
  bed.context.current = {
    tasks: [TASK, OTHER_TASK].map((taskId) => ({
      taskId,
      repoId: REPO,
      worktreePath: `/work/${taskId}`,
      branch: null,
      ports: null,
    })),
    sessionTask: new Map([[SESSION, TASK]]),
    lanes: [],
    appRootPid: LOAD_APP_ROOT,
  };
  return bed;
}

interface StoredFigures {
  subject: string;
  subject_id: string;
  part: string;
  cpu_median: number;
  cpu_peak: number;
  memory_median: number;
  memory_peak: number;
}

function rowOf(
  { at, count }: { at: Date; count: number },
  stored: StoredFigures,
): [string, Figures] {
  return [
    `${String(at.getTime())}/${stored.subject}/${stored.subject_id}/${stored.part}`,
    {
      count,
      cpuMedian: stored.cpu_median,
      cpuPeak: stored.cpu_peak,
      memoryMedian: stored.memory_median,
      memoryPeak: stored.memory_peak,
    },
  ];
}

async function observeWorld({ bed, observe }: World): Promise<void> {
  const minutes = await bed.db.selectFrom("load_minute").selectAll().execute();
  const hours = await bed.db.selectFrom("load_hour").selectAll().execute();
  observe(
    "minutes",
    shown(
      new Map(
        minutes.map((row) =>
          rowOf({ at: row.minute, count: row.samples }, row),
        ),
      ),
    ),
  );
  observe(
    "hours",
    shown(
      new Map(
        hours.map((row) => rowOf({ at: row.hour, count: row.minutes }, row)),
      ),
    ),
  );
}

async function tick(world: World, loads: Loads): Promise<void> {
  const { bed, cpu } = world;
  const now = bed.clock.now().getTime();
  const wall = Math.max(0, now - world.lastTick);
  world.lastTick = now;
  const present = PROCESSES.filter((name) => loads[name] !== null);
  for (const name of PROCESSES) {
    const given = loads[name];
    if (given === null) {
      bed.usage.remove(PIDS[name]);
      continue;
    }
    const cpuNs = (cpu.get(name) ?? 0) + given.cpu * wall * NS_PER_PERCENT_MS;
    cpu.set(name, cpuNs);
    bed.usage.set({ pid: PIDS[name], cpuNs, memoryBytes: given.memory });
  }
  const members = (name: ProcessName) =>
    present.includes(name)
      ? [{ pid: PIDS[name], startedAtSeconds: STARTED_AT_SECONDS }]
      : [];
  bed.snapshots.current = {
    rows: present.map((name) => ({
      pid: PIDS[name],
      ppid: 1,
      pgid: PIDS[name],
      startedAtSeconds: STARTED_AT_SECONDS,
      isZombie: false,
    })),
    owned: [
      { owner: { kind: "session", id: SESSION }, members: members("session") },
      { owner: { kind: "worktree", id: TASK }, members: members("script") },
      {
        owner: { kind: "worktree", id: OTHER_TASK },
        members: members("other-task"),
      },
    ],
  };
  await world.life.sampler.tick();
}

const DRIVER: Handlers<Action, World, Promise<void> | void> = {
  tick: async (world, action) => {
    world.bed.clock.advance(action.after);
    await tick(world, action.loads);
  },
  flush: async (world, action) => {
    const { bed, life, observe } = world;
    bed.clock.advance(action.after);
    if (action.refuses !== null) {
      await sql`create trigger refuse before insert on ${sql.table(`load_${action.refuses}`)} begin select raise(abort, 'disk I/O error'); end`.execute(
        bed.db,
      );
    }
    const isWritten = await life.history.flush().then(
      () => true,
      () => false,
    );
    await sql`drop trigger if exists refuse`.execute(bed.db);
    observe("flush", isWritten);
    await observeWorld(world);
  },
  setBack: ({ bed }, { by }) => {
    bed.clock.advance(-by);
  },
  quit: async (world) => {
    await world.life.history.beforeApplicationShutdown();
    world.life = live(world.bed, world.rollUps);
    await observeWorld(world);
  },
  crash: async (world) => {
    world.life = live(world.bed, world.rollUps);
    await observeWorld(world);
  },
};

function driverWith(rollUps: LoadRollUpDomainService): Driver<History> {
  return async ({ actions }, observe) => {
    booting ??= bootBed();
    const bed = await booting;
    await bed.db.deleteFrom("load_minute").execute();
    await bed.db.deleteFrom("load_hour").execute();
    await bed.db.deleteFrom("load_annotation").execute();
    bed.clock.set(new Date(START));
    const world: World = {
      bed,
      rollUps,
      life: live(bed, rollUps),
      cpu: new Map(),
      lastTick: START,
      observe,
    };
    for (const action of actions) {
      await dispatch(DRIVER, { subject: world, action });
    }
  };
}

class ReplacesTheMinute extends LoadRollUpDomainService {
  public override merge(
    _written: LoadMinuteFigures,
    more: LoadMinuteFigures,
  ): LoadMinuteFigures {
    return more;
  }
}

class TakesTheMedianForThePeak extends LoadRollUpDomainService {
  public override rollUp(minutes: readonly LoadMinuteFigures[]): RollUpFigures {
    const figures = super.rollUp(minutes);
    return { ...figures, cpuPeak: figures.cpuMedian };
  }
}

function ticks(...shares: number[]): Action[] {
  return shares.map((cpu) => ({
    kind: "tick",
    after: 10_000,
    loads: {
      app: { cpu, memory: cpu },
      session: { cpu: cpu * 2, memory: 7 },
      script: null,
      "other-task": { cpu: 3, memory: 11 },
    },
  }));
}

const ORACLE: Oracle<History> = {
  name: "load history",
  owns: [
    "packages/core/src/modules/load/services/load-history/load-history.service.ts",
    "packages/core/src/modules/load/domain/services/load-roll-up/load-roll-up.domain-service.ts",
    "packages/core/src/modules/load/services/load-sampler/load-sampler.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    minutes: "a-minute-holds-each-of-its-samples-once",
    hours: "an-ended-hour-is-rolled-up-from-all-its-minutes",
    flush: "a-refused-write-is-told-and-tried-again",
  },
  histories,
  constructed: {
    "a restart inside a minute, then the end of the hour": {
      actions: [
        { kind: "flush", after: LATEST_KEPT_MS, refuses: null },
        ...ticks(10, 20, 30),
        { kind: "quit" },
        ...ticks(40, 50),
        { kind: "flush", after: 0, refuses: null },
        { kind: "flush", after: HOUR_MS, refuses: null },
      ],
    },
    "a roll-up the table refuses once, over two hours": {
      actions: [
        ...ticks(10, 20, 30, 40, 50),
        { kind: "flush", after: HOUR_MS, refuses: "hour" },
        { kind: "flush", after: 0, refuses: null },
      ],
    },
    "a minute refused, then a crash": {
      actions: [
        ...ticks(10, 20),
        { kind: "flush", after: 0, refuses: "minute" },
        { kind: "crash" },
        ...ticks(30, 40),
        { kind: "flush", after: MINUTE_MS, refuses: null },
      ],
    },
    "a clock set back into a minute already written": {
      actions: [
        ...ticks(10, 20, 30),
        { kind: "flush", after: 10_000, refuses: null },
        { kind: "setBack", by: 2 * MINUTE_MS },
        ...ticks(40, 50, 60, 70),
        { kind: "flush", after: MINUTE_MS, refuses: null },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(new LoadRollUpDomainService()),
  reach: {
    states: [
      "a tick too late",
      "a tick at no later time",
      "a process just seen",
      "a minute written again",
      "a minute written in parts",
      "a refused minute",
      "a refused roll-up",
      "an hour rolled up",
      "several hours rolled up at once",
      "a clock set back",
      "quit with samples held",
      "a crash",
    ],
    classify: (history) => [...simulate(history).states],
  },
  calibrations: [
    {
      name: "a minute that replaces what an earlier life wrote",
      laws: ["a-minute-holds-each-of-its-samples-once"],
      driver: driverWith(new ReplacesTheMinute()),
    },
    {
      name: "a roll-up that takes the median for the peak",
      laws: ["an-ended-hour-is-rolled-up-from-all-its-minutes"],
      driver: driverWith(new TakesTheMedianForThePeak()),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

function tickOf(wait: number, share: number): Action {
  return {
    kind: "tick",
    after: wait,
    loads: {
      app: { cpu: share, memory: share },
      session: { cpu: 400 - share, memory: 7 },
      script: null,
      "other-task": null,
    },
  };
}

const ONLY_THE_SCRIPT: Loads = {
  app: null,
  session: null,
  script: { cpu: 50, memory: 1000 },
  "other-task": null,
};

exhaustiveSuite<History, Action[], Action>(ORACLE, {
  starts: {
    "a minute written, 20 seconds before the hour": [
      tickOf(0, 100),
      tickOf(10_000, 100),
      { kind: "flush", after: 0, refuses: null },
    ],
    "a first tick, half a minute before the hour": [tickOf(0, 100)],
  },
  actions: {
    "tick, idle": tickOf(10_000, 0),
    "tick, busy": tickOf(10_000, 301),
    "tick, another process": {
      kind: "tick",
      after: 10_000,
      loads: ONLY_THE_SCRIPT,
    },
    "tick at the same time": tickOf(0, 100),
    "tick at the latest kept": tickOf(LATEST_KEPT_MS, 100),
    "tick too late": tickOf(LATEST_KEPT_MS + 1, 100),
    flush: { kind: "flush", after: 0, refuses: null },
    "flush a minute later": {
      kind: "flush",
      after: MINUTE_MS,
      refuses: null,
    },
    "flush an hour later": { kind: "flush", after: HOUR_MS, refuses: null },
    "flush, the minute refused": {
      kind: "flush",
      after: 0,
      refuses: "minute",
    },
    "flush an hour later, the roll-up refused": {
      kind: "flush",
      after: HOUR_MS,
      refuses: "hour",
    },
    "set back by 5 seconds": { kind: "setBack", by: 5 * SECOND_MS },
    "set back by 2 minutes": { kind: "setBack", by: 2 * MINUTE_MS },
    quit: { kind: "quit" },
    crash: { kind: "crash" },
  },
  history: ({ start, actions }) => ({ actions: [...start, ...actions] }),
  admissible: null,
  state: null,
});

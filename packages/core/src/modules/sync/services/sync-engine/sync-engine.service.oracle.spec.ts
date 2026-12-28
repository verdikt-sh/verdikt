import { ServerOtherMemberException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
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
import {
  ANSWER_LOST,
  NOTHING_REACHES,
  outlivingItsClient,
} from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import * as fc from "fast-check";
import { expect, vi } from "vitest";

type Action =
  | { kind: "write"; task: number }
  | { kind: "write while a push is in flight"; task: number; during: number }
  | {
      kind: "network";
      carries: "all" | "nothing" | "no answer" | "too late" | "partly too late";
    }
  | { kind: "a push given up on goes on" }
  | { kind: "fail the save after a push" }
  | { kind: "another member is refused" }
  | { kind: "end the session" }
  | { kind: "come back while a push is in flight"; task: number }
  | { kind: "connect" }
  | { kind: "restart" }
  | {
      kind: "restore a backup";
      task: number;
      sinceBackup: number[];
      offlineFirst: boolean;
    }
  | { kind: "tick"; ms: number };

type History = readonly Action[];

const TASKS = 4;
const RUNS = 12;
const MAX_ACTIONS = 12;

const LAWS: Law[] = [
  {
    id: "keeps-its-own-last-write",
    statement:
      "whatever the network, the session or the host do, this device goes on showing the last thing its member wrote",
    authority:
      'sync GLOSSARY.md: "a row whose Outbox entry still waits and the echo of its own writes are left alone"; ADR-0094: "The author is the only writer of a row"',
  },
  {
    id: "delivers-every-write-as-it-last-was",
    statement:
      "once the server answers again and the session is back, the server holds every row as it was last written",
    authority:
      'ADR-0096: "no write can fall between the first upload and the outbox"; ADR-0097: "remove an entry only when the revision it sent is still the entry\'s", "Unreachable, busy or detached: the run stops and the entries wait"; ADR-0183: "then those changed since it last detached"; ADR-0230: "A device holds the work of one member per organisation", so another member who signs in is refused and changes nothing',
  },
  {
    id: "sends-one-push-at-a-time",
    statement: "two pushes of one organisation are never in flight together",
    authority: 'ADR-0097: "so one push at most is in flight"',
  },
  {
    id: "ends-with-nothing-waiting",
    statement: "once everything is delivered, every outbox is empty",
    authority:
      'ADR-0125: "synced means every outbox is empty and the pull caught up"',
  },
];

const task = fc.nat(TASKS - 1);

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ kind: fc.constant("write"), task }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("write while a push is in flight"),
      task,
      during: task,
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("network"),
      carries: fc.constantFrom(
        "all",
        "nothing",
        "no answer",
        "too late",
        "partly too late",
      ),
    }),
  },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("end the session") }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("come back while a push is in flight"),
      task,
    }),
  },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("connect") }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("restart") }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("restore a backup"),
      task,
      sinceBackup: fc.array(task, { minLength: 1, maxLength: 3 }),
      offlineFirst: fc.boolean(),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant("a push given up on goes on") }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("fail the save after a push") }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("another member is refused") }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("tick"),
      ms: fc.constantFrom(1, 1000),
    }),
  },
);

function titleOf(at: number, writes: number): string {
  return `Task ${String(at)}, write ${String(writes)}`;
}

function writesIn(step: Action): number[] {
  if (!("task" in step)) {
    return [];
  }
  if ("sinceBackup" in step) {
    return [...step.sinceBackup, step.task];
  }
  return "during" in step ? [step.task, step.during] : [step.task];
}

function shown(writes: readonly number[]): string[] {
  return writes.map((count, at) => titleOf(at, count));
}

function model(history: History): Observation[] {
  const writes = Array.from({ length: TASKS }, () => 0);
  const observations: Observation[] = [];
  for (const step of history) {
    for (const at of writesIn(step)) {
      writes[at] = (writes[at] ?? 0) + 1;
    }
    observations.push({ checkpoint: "on the device", value: shown(writes) });
  }
  return [
    ...observations,
    { checkpoint: "on the device", value: shown(writes) },
    { checkpoint: "on the server", value: shown(writes) },
    { checkpoint: "in flight together", value: 1 },
    { checkpoint: "waiting", value: false },
  ];
}

type Late = Record<
  "too late" | "partly too late",
  ReturnType<typeof outlivingItsClient>
>;

interface Subject {
  bed: SyncDeliveryBed;
  rename: (at: number) => Promise<void>;
  late: Late;
  afterBoot: (bed: SyncDeliveryBed) => void;
}

function goOn(late: Late): void {
  late["partly too late"].goOn();
  late["too late"].goOn();
}

const HANDLERS: Handlers<Action, Subject, Promise<void>> = {
  write: ({ rename }, step) => rename(step.task),
  "write while a push is in flight": async ({ bed, rename }, step) => {
    let wrote = false;
    bed.duringNextPush(async () => {
      wrote = true;
      await rename(step.during);
    });
    await rename(step.task);
    await bed.engine.wake(null);
    bed.duringNextPush(null);
    if (!wrote) await rename(step.during);
  },
  network: ({ bed, late }, step) => {
    bed.pushThrough(
      {
        all: null,
        nothing: NOTHING_REACHES,
        "no answer": ANSWER_LOST,
        "too late": late["too late"].carrier,
        "partly too late": late["partly too late"].carrier,
      }[step.carries],
    );
    return Promise.resolve();
  },
  "a push given up on goes on": ({ late }) => {
    goOn(late);
    return Promise.resolve();
  },
  "fail the save after a push": ({ bed }) => {
    bed.failSaveAfterNextPush(true);
    return Promise.resolve();
  },
  "another member is refused": async ({ bed }) => {
    await expect(bed.signInAsAnotherMember()).rejects.toThrow(
      ServerOtherMemberException,
    );
  },
  "end the session": ({ bed }) => bed.endSession(),
  "come back while a push is in flight": async ({ bed, rename }, step) => {
    const back: Promise<unknown>[] = [];
    bed.duringNextPush(async () => {
      await bed.server.disconnect(bed.orgId);
      back.push(bed.connect());
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });
    });
    await rename(step.task);
    await bed.engine.wake(null);
    bed.duringNextPush(null);
    await Promise.all(back);
  },
  connect: async ({ bed }) => {
    await bed.connect();
  },
  restart: async ({ bed, afterBoot }) => {
    await bed.restart();
    afterBoot(bed);
  },
  "restore a backup": async ({ bed, rename, late, afterBoot }, step) => {
    bed.pushThrough(null);
    bed.failSaveAfterNextPush(false);
    await bed.connect();
    await bed.settle();
    goOn(late);
    await bed.backUp();
    for (const at of step.sinceBackup) {
      bed.tick();
      await rename(at);
      await bed.settle();
    }
    await bed.restoreBackup();
    afterBoot(bed);
    if (step.offlineFirst) bed.pushThrough(NOTHING_REACHES);
    await rename(step.task);
    await bed.settle();
    bed.pushThrough(null);
    await bed.settle();
  },
  tick: ({ bed }, step) => {
    bed.tick(step.ms);
    return Promise.resolve();
  },
};

function driverWith(
  afterBoot: (bed: SyncDeliveryBed) => void = () => undefined,
): Driver<History> {
  return async (history, observe) => {
    const bed = await bootSyncDelivery({
      restarts: history.some(
        ({ kind }) => kind === "restart" || kind === "restore a backup",
      ),
    });
    try {
      afterBoot(bed);
      await play({ bed, afterBoot }, { history, observe });
    } finally {
      await bed.close();
    }
  };
}

function texts(rows: readonly { text: string }[]): string[] {
  return rows.map(({ text }) => text);
}

async function play(
  { bed, afterBoot }: Pick<Subject, "bed" | "afterBoot">,
  { history, observe }: { history: History; observe: Observe },
): Promise<void> {
  const writes = Array.from({ length: TASKS }, () => 0);
  const rename = async (at: number): Promise<void> => {
    writes[at] = (writes[at] ?? 0) + 1;
    await bed.rename(at, titleOf(at, writes[at]));
  };
  const late: Late = {
    "too late": outlivingItsClient(0),
    "partly too late": outlivingItsClient(1),
  };
  await bed.connect();
  for (let at = 0; at < TASKS; at += 1) {
    await bed.createTask(at, titleOf(at, 0));
    bed.tick();
  }
  await bed.settle();
  for (const step of history) {
    await dispatch(HANDLERS, {
      subject: { bed, rename, late, afterBoot },
      action: step,
    });
    await bed.engine.wake(null);
    observe("on the device", texts(await bed.onDevice()));
  }
  bed.pushThrough(null);
  bed.failSaveAfterNextPush(false);
  await bed.settle();
  bed.tick(1000);
  const member = await bed.connect();
  await bed.settle();
  goOn(late);
  observe("on the device", texts(await bed.onDevice()));
  observe("on the server", texts(bed.onServer()));
  observe("in flight together", bed.mostInFlight);
  observe(
    "waiting",
    (await bed.core.module.get(SyncOutboxesService).waitingInAll(member)) > 0,
  );
}

function classify(history: History): string[] {
  const states: string[] = [];
  let carries = "all";
  let written = false;
  for (const step of history) {
    if (step.kind === "network") {
      if (carries === "no answer" && written) states.push("lost an answer");
      carries = step.carries;
      written = false;
    }
    if (step.kind === "restore a backup") carries = "all";
    written ||= writesIn(step).length > 0;
    if (step.kind !== "network" && step.kind !== "tick") states.push(step.kind);
  }
  return states;
}

const LOST_THEN_WRITTEN: History = [
  { kind: "network", carries: "no answer" },
  { kind: "write", task: 0 },
  { kind: "network", carries: "nothing" },
  { kind: "tick", ms: 1 },
  { kind: "write", task: 1 },
  { kind: "tick", ms: 1 },
  { kind: "write", task: 0 },
];

const ORACLE: Oracle<History> = {
  name: "SyncEngineService",
  owns: [
    "packages/core/src/modules/sync/services/sync-engine/sync-engine.service.ts",
    "packages/core/src/modules/sync/services/sync-push/sync-push.service.ts",
    "packages/core/src/modules/sync/services/sync-runners/sync-runners.service.ts",
  ],
  laws: LAWS,
  limits:
    "tasks of one organisation only; no refusal, no pull of what other devices wrote, no thread resolution, no document; a write is dated and saved in one step; a backup is taken with nothing waiting",
  checkpoints: {
    "on the device": "keeps-its-own-last-write",
    "on the server": "delivers-every-write-as-it-last-was",
    "in flight together": "sends-one-push-at-a-time",
    waiting: "ends-with-nothing-waiting",
  },
  histories: fc.array(action, { maxLength: MAX_ACTIONS }),
  constructed: {
    "an answer lost, then two writes in another order": LOST_THEN_WRITTEN,
    "an answer lost, then a restart": [
      ...LOST_THEN_WRITTEN,
      { kind: "restart" },
      { kind: "network", carries: "all" },
    ],
    "a write at the instant the session ends": [
      { kind: "end the session" },
      { kind: "write", task: 0 },
      { kind: "tick", ms: 1000 },
      { kind: "connect" },
    ],
    "a write during a push": [
      { kind: "write while a push is in flight", task: 0, during: 0 },
    ],
    "a session back during a push": [
      { kind: "come back while a push is in flight", task: 0 },
      { kind: "write", task: 0 },
    ],
    "writes offline, then one alone goes up too late": [
      { kind: "network", carries: "nothing" },
      { kind: "write", task: 0 },
      { kind: "tick", ms: 1 },
      { kind: "write", task: 1 },
      { kind: "network", carries: "partly too late" },
      { kind: "write", task: 2 },
      { kind: "network", carries: "nothing" },
      { kind: "tick", ms: 1 },
      { kind: "write", task: 0 },
      { kind: "network", carries: "all" },
      { kind: "a push given up on goes on" },
    ],
    "a save that fails, then another write": [
      { kind: "fail the save after a push" },
      { kind: "write", task: 0 },
      { kind: "write", task: 1 },
      { kind: "write", task: 2 },
    ],
    "a backup restored one number behind, then a write": [
      {
        kind: "restore a backup",
        task: 1,
        sinceBackup: [0],
        offlineFirst: false,
      },
    ],
    "a backup restored several numbers behind, then a write": [
      {
        kind: "restore a backup",
        task: 0,
        sinceBackup: [0, 1, 0],
        offlineFirst: true,
      },
      { kind: "write", task: 2 },
    ],
    "another member between two writes": [
      { kind: "network", carries: "nothing" },
      { kind: "write", task: 0 },
      { kind: "another member is refused" },
      { kind: "network", carries: "all" },
      { kind: "write", task: 1 },
      { kind: "write", task: 3 },
      { kind: "connect" },
    ],
  },
  model,
  driver: driverWith(),
  reach: {
    states: [
      "write",
      "write while a push is in flight",
      "lost an answer",
      "end the session",
      "come back while a push is in flight",
      "connect",
      "restart",
      "restore a backup",
      "a push given up on goes on",
      "fail the save after a push",
      "another member is refused",
    ],
    classify,
  },
  calibrations: [
    {
      name: "takes an answer to an earlier push for its own",
      laws: ["keeps-its-own-last-write", "delivers-every-write-as-it-last-was"],
      driver: driverWith((bed) => {
        const session = bed.core.module.get(SyncSessionService);
        const push = session.push.bind(session);
        vi.spyOn(session, "push").mockImplementation(async (input) => {
          const answer = await push(input);
          if (!answer.ok) return answer;
          const results = answer.value.results.map((result) => ({
            ...result,
            outcome: "applied" as const,
          }));
          return { ok: true, value: { ...answer.value, results } };
        });
      }),
    },
    {
      name: "acknowledges whatever the revision",
      laws: ["keeps-its-own-last-write", "delivers-every-write-as-it-last-was"],
      driver: driverWith((bed) => {
        const tasks = bed.core.module.get(SyncOutboxesService).of("tasks");
        vi.spyOn(tasks, "acknowledge").mockImplementation((orgId, sent) =>
          tasks.drop(
            orgId,
            sent.map(({ id }) => id),
          ),
        );
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

exhaustiveSuite<History, History, Action>(ORACLE, {
  starts: {
    "everything delivered": [],
    "an answer lost, then a write that waits": LOST_THEN_WRITTEN.slice(0, 5),
  },
  actions: {
    write: { kind: "write", task: 0 },
    "write during a push": {
      kind: "write while a push is in flight",
      task: 0,
      during: 0,
    },
    "the network carries all": { kind: "network", carries: "all" },
    "the network carries nothing": { kind: "network", carries: "nothing" },
    "the network loses the answers": {
      kind: "network",
      carries: "no answer",
    },
    "the network is too late": { kind: "network", carries: "too late" },
    "a push given up on goes on": { kind: "a push given up on goes on" },
    "fail the save after a push": { kind: "fail the save after a push" },
    "another member is refused": { kind: "another member is refused" },
    "end the session": { kind: "end the session" },
    "come back during a push": {
      kind: "come back while a push is in flight",
      task: 0,
    },
    restart: { kind: "restart" },
    "restore a backup": {
      kind: "restore a backup",
      task: 0,
      sinceBackup: [1],
      offlineFirst: true,
    },
  },
  history: ({ start, actions }) => [...start, ...actions],
  admissible: null,
  state: null,
});

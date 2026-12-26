import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { type Limits, NightScheduler } from "./night-scheduler.mts";
import {
  type FinishedRun,
  type Lane,
  LOG_FILE,
  type Task,
} from "./night-task.mts";
import { readProcessTable } from "./process-table.mts";

const FOREVER = "setInterval(() => null, 1000);";
const DETACHED_CHILD = `
const { spawn } = require("node:child_process");
const child = spawn(process.execPath, ["-e", "${FOREVER}"], { detached: true, stdio: "ignore" });
console.log(child.pid);
${FOREVER}`;
const LIMITS: Limits = {
  workers: 2,
  memoryBytes: 8 * 1024 ** 3,
  heapMegabytes: 128,
  graceSeconds: 1,
  tickMs: 100,
};

const folder = realpathSync(mkdtempSync(join(tmpdir(), "night-spec-")));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

interface ScriptOptions {
  overtime?: Task["overtime"];
  code: string;
  seconds?: number;
  followUps?: readonly Task[];
}

function taskOf(
  { code, seconds = 1, followUps = [], overtime = "hung" }: ScriptOptions,
  ends: FinishedRun[],
): Task {
  return {
    kind: "script",
    name: code.slice(0, 20),
    seconds,
    slack: 1,
    overtime,
    launch: () => ({
      file: process.execPath,
      args: ["-e", code],
      cwd: folder,
      env: {},
    }),
    progress: () => 0,
    finished: (run) => {
      ends.push(run);
      return { followUps, keepsFolder: true };
    },
  };
}

function nightOf(
  first: readonly Task[],
  { limits = {}, seconds = 30 }: { limits?: Partial<Limits>; seconds?: number },
): NightScheduler {
  return new NightScheduler({
    first,
    stages: [],
    limits: { ...LIMITS, ...limits },
    endsAt: Date.now() + seconds * 1000,
    runsDir: mkdtempSync(join(folder, "runs-")),
    onChange: () => null,
  });
}

async function isAlive(pid: number): Promise<boolean> {
  return (await readProcessTable()).some((entry) => entry.pid === pid);
}

describe("NightScheduler", () => {
  test("goes on past a run that fails, and plays what it asks for", async () => {
    const ends: FinishedRun[] = [];
    const followUp = taskOf({ code: "process.exit(0)" }, ends);
    await nightOf(
      [taskOf({ code: "process.exit(3)", followUps: [followUp] }, ends)],
      {},
    ).run();

    assert.deepEqual(
      ends.map(({ ending, code }) => [ending, code]),
      [
        ["exited", 3],
        ["exited", 0],
      ],
    );
  });

  test("stops a hung run with the child it detached", async () => {
    const ends: FinishedRun[] = [];
    await nightOf(
      [taskOf({ code: DETACHED_CHILD, seconds: 2 }, ends)],
      {},
    ).run();
    const [run] = ends;
    assert.ok(run);
    const child = Number(readFileSync(join(run.dir, LOG_FILE), "utf8"));

    assert.equal(run.ending, "hung");
    assert.ok(child > 0);
    assert.equal(await isAlive(child), false);
  });

  test("stops what runs at the end of the night and says what it left", async () => {
    const ends: FinishedRun[] = [];
    const tasks = Array.from({ length: 3 }, () =>
      taskOf({ code: FOREVER, seconds: 60 }, ends),
    );
    const night = nightOf(tasks, {
      seconds: 5,
      limits: { graceSeconds: 30 },
    });
    await night.run();

    assert.deepEqual(
      ends.map(({ ending }) => ending),
      ["night over", "night over"],
    );
    assert.deepEqual(
      night.notRun.map(({ why }) => why),
      [
        "cut when the night ended",
        "cut when the night ended",
        "the night ended first",
      ],
    );
  });

  test("puts back what it stops for memory, once", async () => {
    const ends: FinishedRun[] = [];
    const night = nightOf([taskOf({ code: FOREVER, seconds: 60 }, ends)], {
      limits: { memoryBytes: 1024 ** 2 },
    });
    await night.run();

    assert.deepEqual(
      ends.map(({ ending }) => ending),
      ["stopped for memory", "stopped for memory"],
    );
    assert.match(night.notRun[0]?.why ?? "", /stopped twice/u);
  });

  test("tells a run that filled its heap from one that failed", async () => {
    const ends: FinishedRun[] = [];
    const code =
      "const all = []; for (;;) all.push(new Array(1000).fill(all.length));";
    await nightOf([taskOf({ code, seconds: 60 }, ends)], {
      limits: { heapMegabytes: 32 },
    }).run();

    assert.equal(ends[0]?.ending, "out of heap");
  });
});

describe("lanes", () => {
  test("cuts at its time a task that may be cut, and does not call it hung", async () => {
    const ends: FinishedRun[] = [];
    const task = taskOf({ code: FOREVER, overtime: "cut" }, ends);
    await nightOf([task], { limits: { graceSeconds: 60 } }).run();

    assert.deepEqual(
      ends.map(({ ending }) => ending),
      ["cut"],
    );
  });

  test("shares the time by the lanes' shares, and opens a stage after the one before", async () => {
    const ends: FinishedRun[] = [];
    const order: string[] = [];
    const count = { first: 1, large: 6, small: 6 };
    const lane = (name: keyof typeof count, share: number): Lane => ({
      name,
      share,
      left: () => [],
      next: () => {
        if (count[name] === 0) return null;
        count[name] -= 1;
        order.push(name);
        return taskOf({ code: "setTimeout(() => null, 300)" }, ends);
      },
    });
    const night = new NightScheduler({
      first: [],
      stages: [[lane("first", 1)], [lane("small", 1), lane("large", 5)]],
      limits: { ...LIMITS, workers: 1 },
      endsAt: Date.now() + 30_000,
      runsDir: mkdtempSync(join(folder, "runs-")),
      onChange: () => null,
    });
    await night.run();

    assert.equal(order[0], "first");
    assert.equal(ends.length, 13);
    assert.ok(order.slice(1, 8).filter((name) => name === "large").length >= 4);
  });
});

import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { KnownFailures } from "./known-failures.mts";
import { calibrationLane, Search, type Workshop } from "./night-lanes.mts";
import { Ledger } from "./night-ledger.mts";
import {
  type Ending,
  type FinishedRun,
  type Task,
  writeJson,
} from "./night-task.mts";
import { calibrationKey, type OracleSpec } from "./oracle-specs.mts";
import { OracleTasks } from "./oracle-tasks.mts";

const repo = realpathSync(mkdtempSync(join(tmpdir(), "lanes-spec-")));
after(() => {
  rmSync(repo, { recursive: true, force: true });
});

function specOf(name: string, suites: string[]): OracleSpec {
  const path = `${name}.oracle.spec.ts`;
  writeFileSync(join(repo, path), name);
  writeFileSync(join(repo, `${name}.ts`), name);
  return {
    path,
    file: join(repo, path),
    packageDir: repo,
    owns: [`${name}.ts`],
    suites,
  };
}

const LIST = specOf("list", ["exhaustiveSuite"]);
const SERVICE = specOf("service", ["serviceSuite"]);

function workshopOf(nightSeconds = 3600): Workshop {
  const ledger = new Ledger();
  const known = new KnownFailures(ledger, { before: [], accepted: [] });
  const tasks = new OracleTasks(ledger, { repo, known });
  return { ledger, tasks, nightSeconds, workers: 4 };
}

function end(
  task: Task,
  { report, ending = "exited" }: { report: object | null; ending?: Ending },
): void {
  const dir = mkdtempSync(join(repo, "run-"));
  if (report !== null) {
    writeJson(join(dir, "reports/one.json"), { oracle: "one", ...report });
  }
  writeJson(join(dir, "vitest.json"), {
    testResults: [
      {
        status: "passed",
        assertionResults: [{ status: "passed", title: "holds" }],
      },
    ],
  });
  const run: FinishedRun = {
    dir,
    seconds: task.seconds,
    ending,
    code: 0,
    milliseconds: task.seconds * 1000,
    peakBytes: 0,
  };
  task.finished(run);
}

function drain(next: () => Task | null): Task[] {
  const task = next();
  return task === null ? [] : [task, ...drain(next)];
}

const TIMED_OUT = {
  stoppedBy: "time",
  completedDepth: 3,
  histories: 10,
  pruning: true,
};

describe("Search", () => {
  test("gives every oracle a first pass, longer for the services", () => {
    const search = new Search([LIST, SERVICE], workshopOf());
    const lane = search.firstPass();
    const tasks = drain(() => lane.next({ seconds: 3600 }));

    assert.deepEqual(
      tasks.map(({ kind, seconds }) => [kind, seconds]),
      [
        ["exhaustive, pruned", 60],
        ["faults", 300],
        ["interleavings", 300],
      ],
    );
  });

  test("gives longer rounds to what is not finished, and none to what is", () => {
    const search = new Search([LIST], workshopOf());
    const first = search.firstPass().next({ seconds: 3600 });
    assert.ok(first);
    end(first, { report: TIMED_OUT });
    const lane = search.rounds(1);
    const rounds = drain(() => lane.next({ seconds: 3600 }));
    const pruned = rounds.find(({ kind }) => kind === "exhaustive, pruned");
    assert.equal(pruned?.seconds, 180);
    for (const task of rounds) {
      end(task, { report: { ...TIMED_OUT, stoppedBy: "every state seen" } });
    }

    assert.equal(lane.next({ seconds: 3600 }), null);
  });

  test("does not count a round a new failure stopped as time given", () => {
    const search = new Search([LIST], workshopOf());
    const first = search.firstPass().next({ seconds: 3600 });
    assert.ok(first);
    const failure = { law: { id: "keeps-order" }, start: "empty", actions: [] };
    end(first, { report: { ...TIMED_OUT, stoppedBy: "failure", failure } });
    const lane = search.rounds(1);
    const seconds = drain(() => lane.next({ seconds: 3600 }))
      .filter(({ kind }) => kind === "exhaustive, pruned")
      .map((task) => task.seconds);

    assert.deepEqual(seconds, [60]);
  });
});

describe("calibrationLane", () => {
  test("skips what has not changed since it passed, and keeps to a tenth", () => {
    const workshop = workshopOf(600);
    const lane = calibrationLane([LIST, SERVICE], {
      share: 1,
      passed: { [LIST.path]: calibrationKey(LIST) },
      workshop,
    });
    const tasks = drain(() => lane.next({ seconds: 600 }));

    assert.deepEqual(
      tasks.map(({ name, seconds }) => [name, seconds]),
      [["service.oracle", 240]],
    );
  });

  test("runs again once an owned file changes, and remembers what passed", () => {
    const workshop = workshopOf();
    const before = calibrationKey(LIST);
    writeFileSync(join(repo, "list.ts"), "changed");
    const lane = calibrationLane([LIST], {
      share: 1,
      passed: { [LIST.path]: before },
      workshop,
    });
    const task = lane.next({ seconds: 3600 });
    assert.ok(task);
    end(task, { report: null });

    assert.equal(
      workshop.ledger.calibrated.get(LIST.path),
      calibrationKey(LIST),
    );
  });

  test("says a calibration time cut was cut, not broken nor passed", () => {
    const workshop = workshopOf();
    const lane = calibrationLane([LIST], { share: 1, passed: {}, workshop });
    const task = lane.next({ seconds: 3600 });
    assert.ok(task);
    end(task, { report: null, ending: "cut" });

    assert.equal(workshop.ledger.cutCalibrations.length, 1);
    assert.deepEqual(workshop.ledger.broken, []);
    assert.equal(workshop.ledger.calibrated.size, 0);
  });
});

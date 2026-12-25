import { ScriptRunAggregate } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { describe, expect, it } from "vitest";

const OPENED = new Date("2026-01-01T09:00:00.000Z");
const STARTED = new Date("2026-01-01T10:00:00.000Z");
const ENDED = new Date("2026-01-01T10:05:00.000Z");
const LATER = new Date("2026-01-02T10:00:00.000Z");
const MUCH_LATER = new Date("2026-01-02T10:05:00.000Z");
const LOG = {
  lines: [{ n: 0, stream: "out" as const, text: "installing" }],
  dropped: 0,
};
const BLANK = {
  failure: null,
  exitCode: null,
  signal: null,
  fingerprint: null,
  startedAt: null,
  endedAt: null,
  pathSeen: null,
  log: null,
};

function opened(): ScriptRunAggregate {
  return ScriptRunAggregate.open({
    taskId: "task",
    script: "launch",
    at: OPENED,
  });
}

function stateOf(run: ScriptRunAggregate): object {
  return {
    status: run.status,
    failure: run.failure,
    exitCode: run.exitCode,
    signal: run.signal,
    fingerprint: run.fingerprint,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    pathSeen: run.pathSeen,
    log: run.log,
    updatedAt: run.updatedAt,
  };
}

function failed(): ScriptRunAggregate {
  const run = opened();
  run.start({ fingerprint: "old", at: STARTED });
  run.fail({
    failure: "exit",
    exitCode: 127,
    signal: "SIGTERM",
    pathSeen: "/usr/bin",
    log: LOG,
    at: ENDED,
  });
  return run;
}

describe("ScriptRunAggregate", () => {
  it("opens waiting, with nothing of a run yet", () => {
    expect(stateOf(opened())).toEqual({
      ...BLANK,
      status: "waiting",
      updatedAt: OPENED,
    });
  });

  it("keeps when it started, on which bytes, and how it failed", () => {
    expect(stateOf(failed())).toEqual({
      status: "failed",
      failure: "exit",
      exitCode: 127,
      signal: "SIGTERM",
      fingerprint: "old",
      startedAt: STARTED,
      endedAt: ENDED,
      pathSeen: "/usr/bin",
      log: LOG,
      updatedAt: ENDED,
    });
  });

  it.each<[string, (run: ScriptRunAggregate) => void]>([
    [
      "waiting",
      (run) => {
        run.wait(LATER);
      },
    ],
    [
      "declined",
      (run) => {
        run.decline(LATER);
      },
    ],
    [
      "absent",
      (run) => {
        run.miss(LATER);
      },
    ],
  ])("keeps nothing of the run before once %s", (status, change) => {
    const run = failed();

    change(run);

    expect(stateOf(run)).toEqual({ ...BLANK, status, updatedAt: LATER });
  });

  it("passes with nothing of the failure before it", () => {
    const run = failed();

    run.start({ fingerprint: "new", at: LATER });
    run.pass({ log: LOG, at: MUCH_LATER });

    expect(stateOf(run)).toEqual({
      ...BLANK,
      status: "passed",
      exitCode: 0,
      fingerprint: "new",
      startedAt: LATER,
      endedAt: MUCH_LATER,
      log: LOG,
      updatedAt: MUCH_LATER,
    });
  });

  it("fails before it started with nothing of the run before it", () => {
    const run = failed();

    run.fail({
      failure: "prepare",
      exitCode: null,
      signal: null,
      pathSeen: null,
      log: null,
      at: LATER,
    });

    expect(stateOf(run)).toEqual({
      ...BLANK,
      status: "failed",
      failure: "prepare",
      endedAt: LATER,
      updatedAt: LATER,
    });
  });
});

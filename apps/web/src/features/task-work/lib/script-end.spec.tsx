import type { ScriptRun, ScriptRunEnd, StepScriptRun } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  scriptEndLine,
  scriptMessages,
  scriptPathLines,
  stepScriptEnding,
} from "~/features/task-work/lib/script-end";

const END: ScriptRunEnd = {
  failure: "exit",
  exitCode: 1,
  signal: null,
  startedAt: "2026-11-15T10:00:00.000Z",
  endedAt: "2026-11-15T10:00:09.200Z",
  pathSeen: null,
};

function run(state: Partial<ScriptRun["state"]>): ScriptRun {
  return {
    taskId: "0190a4c0-0000-7000-8000-000000000001",
    script: "launch",
    repoName: "platform",
    worktree: "~/Verdikt/worktrees/platform/fix-the-login",
    file: ".verdikt/launch.sh",
    port: 4310,
    state: {
      status: "failed",
      question: null,
      runningSince: null,
      end: null,
      ...state,
    },
    lines: [],
    dropped: 0,
    next: 0,
  };
}

it("gives each script its own messages", () => {
  expect(scriptMessages("launch")).toEqual({
    declined: "SCRIPT.LAUNCH_DECLINED",
    failed: "SCRIPT.LAUNCH_FAILED",
  });
  expect(scriptMessages("teardown")).toEqual({
    declined: "SCRIPT.TEARDOWN_DECLINED",
    failed: "SCRIPT.TEARDOWN_FAILED",
  });
});

it("says the code a script exited with and how long it ran, the way the mockup does", () => {
  expect(scriptEndLine(run({ end: END }))).toBe(
    "launch.sh exited with code 1 after 9.2s",
  );
});

function endOf(end: Partial<ScriptRunEnd>): string | null {
  return scriptEndLine(run({ end: { ...END, exitCode: null, ...end } }));
}

it("says how a script ended when it did not exit by itself", () => {
  expect(endOf({ failure: "signal", signal: "SIGKILL" })).toBe(
    "launch.sh was ended by SIGKILL after 9.2s",
  );
  expect(endOf({ failure: "spawn", startedAt: null })).toBe(
    "launch.sh could not be started: the interpreter on its first line was not found",
  );
  expect(endOf({ failure: "prepare", startedAt: null })).toBe(
    "launch.sh could not be prepared to run",
  );
  expect(endOf({ failure: "unreadable", startedAt: null })).toBe(
    "launch.sh could not be read: it must be a regular file of at most 256 KB, in UTF-8",
  );
  expect(endOf({ failure: "interrupted" })).toBe(
    "launch.sh was cut short when Verdikt quit",
  );
  expect(endOf({ failure: "stopped" })).toBe("launch.sh was stopped");
});

it("says a script stopped before it could end when how it ended is incomplete", () => {
  expect(
    scriptEndLine(run({ end: { ...END, failure: "signal", startedAt: null } })),
  ).toBe("launch.sh stopped before it could end");
  expect(scriptEndLine(run({ end: { ...END, startedAt: null } }))).toBe(
    "launch.sh stopped before it could end",
  );
});

it("says a script never ran when the host knows nothing of a run on a ready worktree", () => {
  expect(scriptEndLine(run({ status: "idle", end: null }))).toBe(
    "launch.sh never ran: Verdikt quit before it could start",
  );
});

it("gives the PATH the script ran with whenever the host kept it, and nothing otherwise", () => {
  const kept = { ...END, exitCode: 3, pathSeen: "/usr/bin:/bin" };

  expect(scriptPathLines(run({ end: kept }))).toEqual([
    "PATH seen by launch.sh:",
    "/usr/bin:/bin",
  ]);
  expect(scriptPathLines(run({ end: END }))).toEqual([]);
  expect(scriptPathLines(run({ status: "passed", end: kept }))).toEqual([]);
});

it("says nothing for a run that did not fail", () => {
  expect(scriptEndLine(run({ status: "passed", end: END }))).toBeNull();
  expect(scriptEndLine(run({ end: null }))).toBeNull();
});

function step(over: Partial<StepScriptRun>): StepScriptRun {
  return {
    id: "run-1/1/0",
    runId: "run-1",
    seq: 1,
    attempt: 0,
    script: "scripts/check.sh",
    status: "failed",
    starting: false,
    ending: "code",
    exitCode: 1,
    signal: null,
    pathSeen: null,
    missingCommand: null,
    log: { lines: [], dropped: 0, next: 0 },
    diff: null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: "2026-12-18T10:00:48.000Z",
    worktree: null,
    port: null,
    ...over,
  };
}

it("says which command a step script did not find, with the PATH it ran with", () => {
  expect(
    stepScriptEnding(
      step({ exitCode: 127, missingCommand: "jq", pathSeen: "/usr/bin:/bin" }),
    ),
  ).toEqual({
    text: "Exited with code 127",
    tone: "error",
    details: ["`jq` not found", "PATH seen by check.sh:", "/usr/bin:/bin"],
  });
  expect(
    stepScriptEnding(step({ exitCode: 127, pathSeen: "/usr/bin:/bin" }))
      ?.details,
  ).toEqual(["PATH seen by check.sh:", "/usr/bin:/bin"]);
  expect(stepScriptEnding(step({}))?.details).toEqual([]);
});

it("says once that a step script did not run because its worktree failed", () => {
  expect(
    stepScriptEnding(step({ ending: "worktree-failed", exitCode: null })),
  ).toEqual({
    text: "The worktree of this task could not be created; the script did not run.",
    tone: "error",
    details: [],
  });
});

it("says nothing yet for a step script still running", () => {
  expect(
    stepScriptEnding(step({ status: "running", ending: null })),
  ).toBeNull();
});

it("says why a step script could not start, unless its log already does", () => {
  const reason = "The worktree is gone. Restart the run.";
  const unstarted = step({ ending: "code", exitCode: null });

  expect(stepScriptEnding(unstarted, reason)?.details).toEqual([
    "The worktree is gone.",
    "Restart the run.",
  ]);
  expect(stepScriptEnding(step({ exitCode: 1 }), reason)?.details).toEqual([]);
  expect(
    stepScriptEnding(
      {
        ...unstarted,
        log: {
          ...unstarted.log,
          lines: [{ n: 0, stream: "err", text: reason }],
        },
      },
      reason,
    )?.details,
  ).toEqual([]);
});

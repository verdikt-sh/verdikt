import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  fakeAgent,
  HOST_EXEC_ARGV,
  reportedAgents,
  reportedArgv,
} from "@repo/host/test/process-probe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_TIMEOUT_MS = 15_000;

describe("the fake claude's log", () => {
  let directory: string;

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-argv-")));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it(
    "tells the arguments and the folder the fake claude started with, apart from the agents it reports",
    async () => {
      const stateFile = join(directory, "agents.log");
      const args = ["--session-id", "4b1f6c1e", "--", "-p starts with a dash"];
      const child = spawn(
        process.execPath,
        [fakeAgent, "pty", stateFile, ...args],
        { cwd: directory, stdio: ["pipe", "ignore", "ignore"] },
      );
      const exited = new Promise((resolve) => child.once("exit", resolve));
      try {
        await vi.waitFor(
          () => {
            expect(reportedArgv(stateFile)).toEqual([
              { pid: child.pid, args, cwd: directory },
            ]);
          },
          { timeout: TEST_TIMEOUT_MS },
        );
        expect(reportedAgents(stateFile)).toEqual([
          { name: "pty", pid: child.pid },
        ]);
      } finally {
        child.kill("SIGKILL");
        await exited;
      }
    },
    TEST_TIMEOUT_MS,
  );

  it("reads nothing from a log that does not exist", () => {
    expect(reportedArgv(join(directory, "missing.log"))).toEqual([]);
  });
});

describe("the Node flags the specs start a host with", () => {
  const STARTS = 32;
  const AT_ONCE = 8;
  const STUCK_AFTER_MS = 5_000;
  const EXIT_WHILE_V8_ALLOCATES = `
    const kept = [];
    for (let i = 0; i < 100_000; i += 1) kept.push({ i });
    setTimeout(() => process.exit(1), 100 + Math.random() * 200);
  `;

  function exitOfOne(): Promise<number | NodeJS.Signals | null> {
    const child = spawn(
      process.execPath,
      [
        ...HOST_EXEC_ARGV,
        "--stress-concurrent-allocation",
        "-e",
        EXIT_WHILE_V8_ALLOCATES,
      ],
      { stdio: "ignore" },
    );
    const stuck = setTimeout(() => child.kill("SIGKILL"), STUCK_AFTER_MS);
    return new Promise((resolve) => {
      child.once("exit", (code, signal) => {
        clearTimeout(stuck);
        resolve(code ?? signal);
      });
    });
  }

  it(
    "let every process exit while the threads of V8 still allocate",
    async () => {
      const exits: (number | NodeJS.Signals | null)[] = [];
      for (let started = 0; started < STARTS; started += AT_ONCE) {
        exits.push(
          ...(await Promise.all(Array.from({ length: AT_ONCE }, exitOfOne))),
        );
      }

      expect(exits).toEqual(Array.from({ length: STARTS }, () => 1));
    },
    TEST_TIMEOUT_MS * 2,
  );
});

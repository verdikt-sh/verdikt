import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, uptime } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import {
  alive,
  fakeAgent,
  hardKill,
  registeredPids,
  reportedAgents,
  requirePid,
  requireWatchdog,
} from "@repo/host/test/process-probe";

import { withApp } from "./launch-app.js";
import { requireNumberField, waitForLine } from "./log-files.js";
import { heading } from "./new-task-screen.js";

const CASES = ["normal", "detached", "detached-apple", "stubborn"];
const EXPECTED = [
  "agent",
  "normal",
  "leaf-detached",
  "detached-apple",
  "leaf-stubborn",
];
const GONE_TIMEOUT_MS = 30_000;

function agentEnv(stateFile: string, cwd: string): Record<string, string> {
  return {
    VERDIKT_TEST_AGENTS: JSON.stringify([
      {
        command: process.execPath,
        args: [fakeAgent, "agent", stateFile, ...CASES],
        cwd,
      },
    ]),
  };
}

async function agentsSeen(
  stateFile: string,
  userData: string,
): Promise<number[]> {
  await expect
    .poll(() => {
      const seen = reportedAgents(stateFile);
      const names = seen.map((entry) => entry.name);
      const known = registeredPids(userData);
      return (
        EXPECTED.every((name) => names.includes(name)) &&
        seen.every((entry) => known.includes(entry.pid))
      );
    })
    .toBe(true);
  return reportedAgents(stateFile).map((entry) => entry.pid);
}

async function hostPidOf(userData: string): Promise<number> {
  const ready = await waitForLine(join(userData, "logs"), {
    file: "main.log",
    match: (line) => line.service === "main" && line.msg === "host ready",
  });
  return requireNumberField(ready, "pid");
}

async function expectGone(pids: readonly number[]): Promise<void> {
  await expect
    .poll(() => alive(pids), { timeout: GONE_TIMEOUT_MS })
    .toEqual([]);
}

test.describe("the process module in the real app", () => {
  test("quitting the app stops agents, even those that ignore SIGTERM, and the watchdog", async () => {
    const userData = test.info().outputPath("user-data");
    const stateFile = test.info().outputPath("agents.jsonl");
    const cwd = realpathSync(tmpdir());
    let pids: number[] = [];
    try {
      await withApp(
        userData,
        async (app) => {
          await app.firstWindow();
          const hostPid = await hostPidOf(userData);
          pids = await agentsSeen(stateFile, userData);
          pids.push(requireWatchdog(hostPid));
          await app.close();
          await expectGone([...pids, hostPid]);
        },
        { env: agentEnv(stateFile, cwd) },
      );
      expect(registeredPids(userData)).toEqual([]);
    } finally {
      hardKill(pids);
    }
  });

  test("a killed host takes its agents with it, and the restarted host starts clean", async () => {
    const userData = test.info().outputPath("user-data");
    const stateFile = test.info().outputPath("agents.jsonl");
    const cwd = realpathSync(tmpdir());
    let pids: number[] = [];
    try {
      await withApp(
        userData,
        async (app) => {
          await app.firstWindow();
          const hostPid = await hostPidOf(userData);
          pids = await agentsSeen(stateFile, userData);
          const watchdog = requireWatchdog(hostPid);

          process.kill(hostPid, "SIGKILL");

          await expectGone([...pids, watchdog]);
          await expect
            .poll(
              () =>
                alive(reportedAgents(stateFile).map((entry) => entry.pid))
                  .length,
            )
            .toBeGreaterThan(0);
        },
        { env: agentEnv(stateFile, cwd) },
      );
      await expectGone(reportedAgents(stateFile).map((entry) => entry.pid));
    } finally {
      hardKill([
        ...pids,
        ...reportedAgents(stateFile).map((entry) => entry.pid),
      ]);
    }
  });

  test("a killed main process takes everything with it", async () => {
    const userData = test.info().outputPath("user-data");
    const stateFile = test.info().outputPath("agents.jsonl");
    const cwd = realpathSync(tmpdir());
    let pids: number[] = [];
    try {
      await withApp(
        userData,
        async (app) => {
          await app.firstWindow();
          const hostPid = await hostPidOf(userData);
          pids = await agentsSeen(stateFile, userData);
          pids.push(requireWatchdog(hostPid));

          process.kill(requirePid(app.process()), "SIGKILL");

          await expectGone([...pids, hostPid]);
        },
        { env: agentEnv(stateFile, cwd) },
      );
    } finally {
      hardKill(pids);
    }
  });

  test("a second install starting and quitting spares the first install's agents", async () => {
    const userData = test.info().outputPath("user-data");
    const otherUserData = test.info().outputPath("other-user-data");
    const stateFile = test.info().outputPath("agents.jsonl");
    const cwd = realpathSync(tmpdir());
    let pids: number[] = [];
    try {
      await withApp(
        userData,
        async (app) => {
          await app.firstWindow();
          pids = await agentsSeen(stateFile, userData);

          await withApp(otherUserData, async (other) => {
            await other.firstWindow();
            await hostPidOf(otherUserData);
          });

          expect(alive(pids)).toEqual(pids);
          expect(registeredPids(userData)).toEqual(
            expect.arrayContaining(pids),
          );
        },
        { env: agentEnv(stateFile, cwd) },
      );
      await expectGone(pids);
    } finally {
      hardKill(pids);
    }
  });

  test("the next start stops a leftover proven ours and spares the rest", async () => {
    const userData = test.info().outputPath("user-data");
    mkdirSync(userData, { recursive: true });
    const id = "11111111-2222-4333-8444-666666666666";
    const launcher = (env: string): number => {
      const code = `const c = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore", env: ${env} }); c.unref(); process.stdout.write(String(c.pid));`;
      const result = spawnSync(process.execPath, ["-e", code], {
        cwd: userData,
        encoding: "utf8",
      });
      const pid = Number(result.stdout.trim());
      if (!Number.isInteger(pid) || pid <= 0) {
        throw new Error(`no pid: ${result.stdout} ${result.stderr}`);
      }
      return pid;
    };
    const ours = launcher(`{ VERDIKT_PROCESS_ID: ${JSON.stringify(id)} }`);
    const theirs = launcher(`{ VERDIKT_PROCESS_ID: "another" }`);
    const now = Math.floor(Date.now() / 1000);
    writeFileSync(
      join(userData, "processes.json"),
      JSON.stringify({
        version: 1,
        bootTimeSeconds: Math.round(now - uptime()),
        processes: [
          {
            id,
            owner: { kind: "session", id: "old" },
            cwd: "/somewhere/else",
            tree: {
              root: { pid: 999_997, startedAtSeconds: now - 5 },
              members: [],
            },
          },
        ],
        suspects: [],
      }),
    );
    try {
      await withApp(userData, async (app) => {
        await app.firstWindow();
        await expectGone([ours]);
        expect(alive([theirs])).toEqual([theirs]);
      });
    } finally {
      hardKill([ours, theirs]);
    }
  });

  test("with the network cut, the app still works and the host opens no socket", async () => {
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      const hostPid = await hostPidOf(userData);
      await app.evaluate(async ({ session }) => {
        session.defaultSession.enableNetworkEmulation({ offline: true });
      });
      await page.reload();
      await expect(heading(page)).toBeVisible();
      const sockets = spawnSync(
        process.platform === "darwin" ? "/usr/sbin/lsof" : "/usr/bin/lsof",
        ["-nP", "-a", "-p", String(hostPid), "-i"],
        { encoding: "utf8" },
      );
      expect(sockets.stdout).toBe("");
    });
  });

  test("the door of the command is only its owner's, and closes with the app", async () => {
    const userData = test.info().outputPath("user-data");
    const folder = join(userData, "command");
    const placeFile = join(folder, "host.json");
    await withApp(userData, async (app) => {
      await app.firstWindow();
      await expect.poll(() => existsSync(placeFile)).toBe(true);
      const place: unknown = JSON.parse(readFileSync(placeFile, "utf8"));
      const socket: unknown = Reflect.get(Object(place), "socket");
      if (typeof socket !== "string") {
        throw new Error("the place file names no socket");
      }
      expect(
        [folder, placeFile, socket].map((path) => statSync(path).mode % 0o1000),
      ).toEqual([0o700, 0o600, 0o600]);
      await app.close();
      await expect
        .poll(() => [placeFile, socket].filter((path) => existsSync(path)))
        .toEqual([]);
    });
  });
});

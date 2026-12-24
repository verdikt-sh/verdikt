import { type ChildProcess, fork } from "node:child_process";
import { fileURLToPath } from "node:url";

import { HOST_ENV } from "@repo/host/host-protocol";
import {
  isPtyProcessToParentMessage,
  PTY_PROCESS_CHANNEL,
  PTY_PROCESS_SHUTDOWN,
  type PtyProcessToParentMessage,
} from "@repo/host/pty-process-protocol";
import {
  electronParentPort,
  HOST_EXEC_ARGV,
  PARENT_PORT_SEND_CHANNEL,
} from "@repo/host/test/process-probe";
import { afterEach, describe, expect, it } from "vitest";

const TEST_TIMEOUT_MS = 15_000;
const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const entry = fileURLToPath(new URL("pty-process.ts", import.meta.url));
const CRASH_SOON = `data:text/javascript,${encodeURIComponent(
  'setTimeout(() => { throw new Error("pty boom"); }, 50);',
)}`;

type Exit = { code: number | null; signal: NodeJS.Signals | null };

type RunningPtyProcess = {
  child: ChildProcess;
  ready: Promise<PtyProcessToParentMessage>;
  exited: Promise<Exit>;
  lines: () => Record<string, unknown>[];
};

const started: ChildProcess[] = [];

function startPtyProcess(preload: string[] = []): RunningPtyProcess {
  const child = fork(entry, [], {
    cwd: packageRoot,
    execArgv: [...HOST_EXEC_ARGV, ...preload],
    env: { ...process.env, [HOST_ENV.runId]: "run-7" },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  started.push(child);
  const stdout: string[] = [];
  child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk.toString()));
  const ready = new Promise<PtyProcessToParentMessage>((resolve) => {
    child.on("message", (message) => {
      if (isPtyProcessToParentMessage(message)) resolve(message);
    });
  });
  const exited = new Promise<Exit>((resolve) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  return {
    child,
    ready,
    exited,
    lines: () =>
      stdout
        .join("")
        .split("\n")
        .filter((line) => line !== "")
        .map((line): Record<string, unknown> => JSON.parse(line)),
  };
}

describe("the pty process", () => {
  afterEach(() => {
    for (const child of started.splice(0)) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
      }
    }
  });

  it(
    "says it started, under its own service and run, then tells its parent it is ready",
    async () => {
      const ptyProcess = startPtyProcess();

      const ready = await ptyProcess.ready;

      expect(ready.pid).toBe(ptyProcess.child.pid);
      expect(ptyProcess.lines()).toContainEqual(
        expect.objectContaining({
          msg: "pty process started",
          service: "pty",
          run: "run-7",
          pid: ptyProcess.child.pid,
        }),
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "exits when its parent asks it to shut down",
    async () => {
      const ptyProcess = startPtyProcess();
      await ptyProcess.ready;

      ptyProcess.child.send({ type: PTY_PROCESS_SHUTDOWN });

      await expect(ptyProcess.exited).resolves.toEqual({
        code: 0,
        signal: null,
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "exits when its parent goes away",
    async () => {
      const ptyProcess = startPtyProcess();
      await ptyProcess.ready;

      ptyProcess.child.disconnect();

      await expect(ptyProcess.exited).resolves.toEqual({
        code: 0,
        signal: null,
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "stops with a warning once the host closes its channel",
    async () => {
      const ptyProcess = startPtyProcess(["--import", electronParentPort]);
      await ptyProcess.ready;

      ptyProcess.child.send({
        type: PARENT_PORT_SEND_CHANNEL,
        channelType: PTY_PROCESS_CHANNEL,
        closeOwnEnd: true,
      });

      await expect(ptyProcess.exited).resolves.toEqual({
        code: 0,
        signal: null,
      });
      expect(ptyProcess.lines()).toContainEqual(
        expect.objectContaining({
          level: "warn",
          msg: "the host channel closed, the pty process stops",
        }),
      );
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "logs a crash as fatal and exits with an error",
    async () => {
      const ptyProcess = startPtyProcess(["--import", CRASH_SOON]);

      await expect(ptyProcess.exited).resolves.toEqual({
        code: 1,
        signal: null,
      });
      expect(ptyProcess.lines()).toContainEqual(
        expect.objectContaining({ level: "fatal", msg: "pty process crashed" }),
      );
    },
    TEST_TIMEOUT_MS,
  );
});

import { spawn } from "node:child_process";
import { createConnection, createServer, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

import { isJsonObject, stringField } from "../lib/json.mts";

const NAME = "machine-queue";
const HOST = "127.0.0.1";
const PORT = 47_613;
const HELD = "VERDIKT_MACHINE_QUEUE";
const LONGEST_WAIT_MS = 20 * 60_000;
const ANSWER_MS = 5_000;
const MINUTE_MS = 60_000;
const SILENT_TRIES = 5;
const BETWEEN_TRIES_MS = 200;

const RUNS_FEW_SPECS = /\.spec(?:\.|$)|^--(?:list|help)$/u;

export type Holder = { queue: string; folder: string; command: string };

type Turn =
  | { kind: "held"; leave: () => void }
  | { kind: "taken" }
  | { kind: "unavailable"; reason: string };

export type QueueOptions = {
  port: number;
  longestWaitMs: number;
  answerMs: number;
  say: (line: string) => void;
};

const DEFAULTS: QueueOptions = {
  port: PORT,
  longestWaitMs: LONGEST_WAIT_MS,
  answerMs: ANSWER_MS,
  say: (line) => console.error(`${NAME}: ${line}`),
};

export function skipsQueue(
  command: readonly string[],
  env: NodeJS.ProcessEnv,
): boolean {
  return (
    Boolean(env.CI) ||
    env[HELD] !== undefined ||
    command.some((word) => RUNS_FEW_SPECS.test(word))
  );
}

function takeTurn(holder: Holder, port: number): Promise<Turn> {
  return new Promise((resolve) => {
    const waiting = new Set<Socket>();
    const server = createServer((socket) => {
      waiting.add(socket);
      socket.on("error", () => socket.destroy());
      socket.on("close", () => waiting.delete(socket));
      socket.write(`${JSON.stringify(holder)}\n`);
    });
    server.once("error", (error: NodeJS.ErrnoException) => {
      resolve(
        error.code === "EADDRINUSE"
          ? { kind: "taken" }
          : { kind: "unavailable", reason: error.message },
      );
    });
    server.listen({ host: HOST, port, exclusive: true }, () =>
      resolve({
        kind: "held",
        leave: () => {
          server.close();
          for (const socket of waiting) socket.destroy();
        },
      }),
    );
  });
}

function holderIn(line: string): Holder | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isJsonObject(parsed)) return null;
  const queue = stringField(parsed, "queue");
  const folder = stringField(parsed, "folder");
  const command = stringField(parsed, "command");
  return queue !== NAME || folder === null || command === null
    ? null
    : { queue, folder, command };
}

type Wait = "ended" | "too long" | "silent" | "not ours";

function waitForHolder(
  options: QueueOptions,
  deadline: number,
  onHolder: (holder: Holder) => void,
): Promise<Wait> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: HOST, port: options.port });
    let text = "";
    let known = false;
    const settle = (wait: Wait): void => {
      clearTimeout(answer);
      clearTimeout(limit);
      socket.destroy();
      resolve(wait);
    };
    const answer = setTimeout(() => settle("not ours"), options.answerMs);
    const limit = setTimeout(
      () => settle("too long"),
      Math.max(0, deadline - Date.now()),
    );
    socket.on("data", (chunk) => {
      if (known) return;
      text += chunk.toString("utf8");
      if (!text.includes("\n")) return;
      const holder = holderIn(text);
      if (holder === null) {
        settle("not ours");
        return;
      }
      known = true;
      clearTimeout(answer);
      onHolder(holder);
    });
    socket.on("error", () => settle(known ? "ended" : "silent"));
    socket.on("close", () => settle(known ? "ended" : "silent"));
  });
}

function nothingHeld(): void {}

export async function enterQueue(
  { folder, command }: { folder: string; command: string },
  given: Partial<QueueOptions> = {},
): Promise<() => void> {
  const options = { ...DEFAULTS, ...given };
  const deadline = Date.now() + options.longestWaitMs;
  let silent = 0;
  for (;;) {
    const turn = await takeTurn({ queue: NAME, folder, command }, options.port);
    if (turn.kind === "held") return turn.leave;
    if (turn.kind === "unavailable") {
      options.say(`no queue on this machine (${turn.reason}): running now`);
      return nothingHeld;
    }
    const wait = await waitForHolder(options, deadline, (holder) => {
      const minutes = Math.ceil((deadline - Date.now()) / MINUTE_MS);
      options.say(
        `waiting for \`${holder.command}\` in ${holder.folder}, at most ${minutes} more minute(s)`,
      );
    });
    if (wait === "too long") {
      options.say("waited long enough: running beside the other suite");
      return nothingHeld;
    }
    silent = wait === "silent" ? silent + 1 : 0;
    if (wait === "not ours" || silent === SILENT_TRIES) {
      options.say(
        `port ${options.port} answers, but not as a test suite of Verdikt: running now`,
      );
      return nothingHeld;
    }
    if (wait === "silent") await sleep(BETWEEN_TRIES_MS);
  }
}

function run(command: readonly string[]): void {
  const [program = "", ...args] = command;
  const child = spawn(program, args, {
    stdio: "inherit",
    env: { ...process.env, [HELD]: "held" },
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => child.kill(signal));
  }
  child.on("error", (error) => {
    console.error(`${NAME}: ${error.message}`);
    process.exit(1);
  });
  child.on("exit", (code) => process.exit(code ?? 1));
}

if (process.argv[1] === import.meta.filename) {
  const command = process.argv.slice(2);
  if (!skipsQueue(command, process.env)) {
    await enterQueue({ folder: process.cwd(), command: command.join(" ") });
  }
  run(command);
}

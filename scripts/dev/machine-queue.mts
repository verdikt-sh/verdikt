import { spawn } from "node:child_process";
import { createConnection, createServer, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

import { isJsonObject, stringField } from "../lib/json.mts";

const NAME = "machine-queue";
const HOST = "127.0.0.1";
const PORT = 47_613;
const HELD = "VERDIKT_MACHINE_QUEUE";
const LONGEST_WAIT_MS = 3 * 60 * 60_000;
const REMIND_MS = 10 * 60_000;
const ANSWER_MS = 5_000;
const SILENT_TRIES = 5;
const BETWEEN_TRIES_MS = 200;

const RUNS_FEW_SPECS = /\.spec(?:\.|$)|^--(?:list|help)$/u;

export type Holder = { queue: string; folder: string; command: string };

type Turn =
  | { kind: "held"; leave: () => void }
  | { kind: "taken" }
  | { kind: "unavailable"; reason: string };

export type QueueOptions = {
  ports: readonly number[];
  longestWaitMs: number;
  remindMs: number;
  answerMs: number;
  say: (line: string) => void;
};

const DEFAULTS: QueueOptions = {
  ports: [PORT],
  longestWaitMs: LONGEST_WAIT_MS,
  remindMs: REMIND_MS,
  answerMs: ANSWER_MS,
  say: (line) => console.error(`${NAME}: ${line}`),
};

export function needsNoTurn(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.CI) || env[HELD] !== undefined;
}

export function skipsQueue(
  command: readonly string[],
  env: NodeJS.ProcessEnv,
): boolean {
  return needsNoTurn(env) || command.some((word) => RUNS_FEW_SPECS.test(word));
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
  port: number,
  options: QueueOptions,
  signal: AbortSignal,
  onHolder: (holder: Holder) => void,
): Promise<Wait> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: HOST, port });
    let text = "";
    let known = false;
    const settle = (wait: Wait): void => {
      clearTimeout(answer);
      clearTimeout(limit);
      signal.removeEventListener("abort", stop);
      socket.destroy();
      resolve(wait);
    };
    const stop = (): void => settle("ended");
    signal.addEventListener("abort", stop);
    const answer = setTimeout(() => settle("not ours"), options.answerMs);
    const limit = setTimeout(() => settle("too long"), options.longestWaitMs);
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

type Place = {
  port: number;
  silent: number;
  holder: Holder | null;
  wait: Promise<{ place: Place; wait: Wait }> | null;
};

export async function enterQueue(
  { folder, command }: { folder: string; command: string },
  given: Partial<QueueOptions> = {},
): Promise<() => void> {
  const options = { ...DEFAULTS, ...given };
  const since = new Date().toTimeString().slice(0, 5);
  const waiting = new AbortController();
  let places = options.ports.map((port): Place => ({
    port,
    silent: 0,
    holder: null,
    wait: null,
  }));
  const sayWhoRuns = (): void => {
    const holders = places.flatMap(({ holder }) => holder ?? []);
    if (holders.length === 0 || holders.length < places.length) return;
    const suites = holders.map((one) => `\`${one.command}\` in ${one.folder}`);
    options.say(`waiting since ${since} for ${suites.join(" or ")}`);
  };
  const giveUp = (place: Place, reason: string): void => {
    places = places.filter((other) => other !== place);
    options.say(
      places.length === 0 ? `${reason}: running now` : `${reason}: ignoring it`,
    );
    sayWhoRuns();
  };
  const watch = (place: Place): void => {
    place.wait = waitForHolder(
      place.port,
      options,
      waiting.signal,
      (holder) => {
        place.holder = holder;
        sayWhoRuns();
      },
    ).then((wait) => ({ place, wait }));
  };
  const reminder = setInterval(sayWhoRuns, options.remindMs);
  try {
    while (places.length > 0) {
      for (const place of places) {
        if (place.wait !== null) continue;
        const { port } = place;
        const turn = await takeTurn({ queue: NAME, folder, command }, port);
        if (turn.kind === "held") return turn.leave;
        if (turn.kind === "unavailable") {
          giveUp(place, `no queue on port ${port} (${turn.reason})`);
          continue;
        }
        watch(place);
      }
      if (places.length === 0) break;
      const { place, wait } = await Promise.race(
        places.flatMap((one) => one.wait ?? []),
      );
      place.wait = null;
      place.holder = null;
      if (wait === "too long") {
        options.say("waited long enough: running beside the other suite");
        return nothingHeld;
      }
      place.silent = wait === "silent" ? place.silent + 1 : 0;
      if (wait === "not ours" || place.silent === SILENT_TRIES) {
        giveUp(
          place,
          `port ${place.port} answers, but not as a test suite of Verdikt`,
        );
      } else if (wait === "silent") {
        await sleep(BETWEEN_TRIES_MS);
      }
    }
    return nothingHeld;
  } finally {
    clearInterval(reminder);
    waiting.abort();
  }
}

function run(command: readonly string[], env: NodeJS.ProcessEnv): void {
  const [program = "", ...args] = command;
  const child = spawn(program, args, {
    stdio: "inherit",
    env,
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
  if (skipsQueue(command, process.env)) {
    run(command, process.env);
  } else {
    await enterQueue({ folder: process.cwd(), command: command.join(" ") });
    run(command, { ...process.env, [HELD]: "held" });
  }
}

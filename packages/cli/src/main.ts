import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { appOpeningOf } from "@repo/cli/app-opening";
import {
  CommandClient,
  type GestureRan,
  type SessionGesture,
} from "@repo/cli/command-client";
import { currentFolder } from "@repo/cli/current-folder";
import { answerTyped, textPiped } from "@repo/cli/terminal";
import { COMMAND_EXIT } from "@repo/host/command/command-exit";

const APP_PACKAGE = ["..", "..", "package.json"];
const ARGUMENTS_AT = 2;

const interrupted = new AbortController();
const { stdin, stdout, stderr } = process;

const NO_ANSWER = "Verdikt did not answer.";

function runGesture({
  command,
  argv,
  captured,
}: SessionGesture): Promise<GestureRan> {
  return new Promise((resolve) => {
    const written: Buffer[] = [];
    const piped = captured ? "pipe" : "inherit";
    const child = spawn(command, [...argv], {
      stdio: ["inherit", piped, piped],
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream?.on("data", (bytes: Buffer) => {
        written.push(bytes);
      });
    }
    child.once("error", () => {
      if (!captured) {
        stderr.write(`${NO_ANSWER}\n`);
      }
      resolve({ exit: COMMAND_EXIT.refused, said: NO_ANSWER });
    });
    child.once("close", (code) => {
      resolve({
        exit: code ?? COMMAND_EXIT.interrupted,
        said: Buffer.concat(written).toString("utf8"),
      });
    });
  });
}

function openApp(app: string): Promise<boolean> {
  const { command, args, env } = appOpeningOf({
    app,
    platform: process.platform,
    env: process.env,
  });
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env,
      detached: true,
      stdio: "ignore",
    });
    child.once("error", () => {
      resolve(false);
    });
    child.once("spawn", () => {
      child.unref();
      resolve(true);
    });
  });
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function versionOfApp(): Promise<string | null> {
  const file = join(dirname(process.argv[1] ?? ""), ...APP_PACKAGE);
  try {
    const read: unknown = JSON.parse(await readFile(file, "utf8"));
    const version: unknown = Reflect.get(Object(read), "version");
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

const onInterrupt = (): void => {
  interrupted.abort();
};

process.on("SIGINT", onInterrupt);
stdout.on("error", onInterrupt);

const typed = { input: stdin, output: stderr, onInterrupt };

new CommandClient({
  argv: process.argv.slice(ARGUMENTS_AT),
  env: process.env,
  cwd: currentFolder({
    cwd: () => process.cwd(),
    pwd: process.env.PWD ?? null,
  }),
  pid: process.pid,
  width: stdout.isTTY ? stdout.columns : null,
  tty: stdin.isTTY && stderr.isTTY,
  signal: interrupted.signal,
  stdin: () => textPiped(stdin),
  version: versionOfApp,
  out: (written) => {
    stdout.write(written);
  },
  err: (text) => {
    stderr.write(text);
  },
  confirm: (text) => answerTyped(typed, { text, shown: true }),
  hidden: (text) =>
    stdin.isTTY ? answerTyped(typed, { text, shown: false }) : textPiped(stdin),
  openApp,
  pause,
  runGesture,
})
  .run()
  .then(
    (exit) => {
      process.exitCode = exit;
    },
    (error: unknown) => {
      stderr.write(`${error instanceof Error ? error.message : "Failed"}\n`);
      process.exitCode = COMMAND_EXIT.refused;
    },
  );

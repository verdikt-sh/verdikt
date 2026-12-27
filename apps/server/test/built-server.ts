import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { ORGANIZATION_NAME, testBlobDir } from "./server-under-test";

export const MAIN = fileURLToPath(new URL("../dist/main.js", import.meta.url));

export const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

const GIVE_UP_MS = 30_000;

export function assertBuilt(): void {
  if (!existsSync(MAIN) || !existsSync(CLI)) {
    throw new Error(
      `${MAIN} or ${CLI} is missing: build the server first (pnpm --filter server build), which turbo does before \`pnpm test\`.`,
    );
  }
}

export async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  probe.close();
  await once(probe, "close");
  if (address === null || typeof address === "string") {
    throw new Error("the probe listens on no port");
  }
  return address.port;
}

export interface BuiltServerOptions {
  databaseUrl: string;
  port: number;
  logLevel?: string;
  environment?: Record<string, string>;
}

export class BuiltServer {
  public readonly exit: Promise<number | null>;

  public readonly baseUrl: string;

  readonly #child: ChildProcess;

  #output = "";

  public constructor(options: BuiltServerOptions) {
    this.baseUrl = `http://127.0.0.1:${options.port}`;
    this.#child = spawn(process.execPath, [MAIN], {
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        NODE_ENV: "production",
        LOG_LEVEL: options.logLevel ?? "warn",
        PORT: String(options.port),
        DATABASE_URL: options.databaseUrl,
        VERDIKT_PUBLIC_URL: `http://localhost:${options.port}`,
        VERDIKT_ORGANIZATION_NAME: ORGANIZATION_NAME,
        VERDIKT_BLOB_DIR: testBlobDir(),
        VERDIKT_DISK_ALERT: "off",
        ...options.environment,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.#child.stdout?.on("data", (chunk: Buffer) => {
      this.#output += chunk.toString();
    });
    this.#child.stderr?.on("data", (chunk: Buffer) => {
      this.#output += chunk.toString();
    });
    this.exit = new Promise((resolve) => {
      this.#child.once("exit", (code) => resolve(code));
    });
  }

  public output(): string {
    return this.#output;
  }

  public async firstAnswer(path = "/health"): Promise<number> {
    const startedAt = performance.now();
    const child = { exited: false };
    void this.exit.then(() => {
      child.exited = true;
    });
    while (performance.now() - startedAt < GIVE_UP_MS && !child.exited) {
      const answered = await fetch(`${this.baseUrl}${path}`).then(
        (response) => response.status === 200,
        () => false,
      );
      if (answered) {
        return performance.now() - startedAt;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`the server never answered ${path}:\n${this.output()}`);
  }

  public async stop(): Promise<void> {
    this.#child.kill("SIGTERM");
    await this.exit;
  }
}

export interface CliRun {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface CliOptions {
  databaseUrl: string;
  args: string[];
  publicUrl?: string;
  giveUpMs?: number;
  environment?: Record<string, string>;
}

export function runCli({
  databaseUrl,
  args,
  publicUrl = "http://localhost:3000",
  giveUpMs = GIVE_UP_MS,
  environment = {},
}: CliOptions): Promise<CliRun> {
  const child = spawn(process.execPath, [CLI, ...args], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      NODE_ENV: "production",
      LOG_LEVEL: "info",
      DATABASE_URL: databaseUrl,
      VERDIKT_PUBLIC_URL: publicUrl,
      VERDIKT_ORGANIZATION_NAME: ORGANIZATION_NAME,
      VERDIKT_BLOB_DIR: testBlobDir(),
      VERDIKT_DISK_ALERT: "off",
      ...environment,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const run = { stdout: "", stderr: "" };
  child.stdout.on("data", (chunk: Buffer) => {
    run.stdout += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    run.stderr += chunk.toString();
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(
        new Error(
          `the CLI never gave the hand back:\n${run.stdout}\n${run.stderr}`,
        ),
      );
    }, giveUpMs);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, ...run });
    });
  });
}

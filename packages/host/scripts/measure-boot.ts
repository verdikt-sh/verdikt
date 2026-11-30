import { fork } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  HOST_ENV,
  HOST_FATAL,
  HOST_READY,
  HOST_SHUTDOWN,
  isHostToParentMessage,
} from "@repo/host/host-protocol";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import {
  bootFigures,
  brokenFigures,
  median,
  secondFastest,
} from "./boot-figures.js";

const RUNS = Number(process.env.VERDIKT_BOOT_RUNS ?? 7);
const bundle = fileURLToPath(new URL("../dist/host.mjs", import.meta.url));

type Sample = { bootMs: number; wallMs: number };

function bootOnce(directory: string): Promise<Sample> {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now();
    const child = fork(bundle, [], {
      execArgv: [],
      env: {
        ...process.env,
        [HOST_ENV.databasePath]: join(directory, "app.db"),
        [HOST_ENV.compileCacheDir]: join(directory, "compile-cache"),
        [HOST_ENV.adapters]: "native",
      },
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    let sample: Sample | undefined;
    child.on("message", (message) => {
      if (!isHostToParentMessage(message)) {
        return;
      }
      if (message.type === HOST_FATAL) {
        reject(new Error(message.message));
        return;
      }
      if (message.type !== HOST_READY) {
        return;
      }
      sample = {
        bootMs: message.bootMs,
        wallMs: performance.now() - startedAt,
      };
      child.send({ type: HOST_SHUTDOWN });
    });
    child.on("exit", (code) => {
      if (sample && code === 0) {
        resolve(sample);
        return;
      }
      reject(new Error(`host exited with code ${String(code)}`));
    });
  });
}

const directory = mkdtempSync(join(tmpdir(), "verdikt-boot-"));
try {
  const samples: Sample[] = [];
  for (let run = 0; run < RUNS; run += 1) {
    samples.push(await bootOnce(directory));
  }
  const [cold, ...warm] = samples;
  const warmMs = warm.map((sample) => sample.bootMs);
  const wallMs = median(warm.map((sample) => sample.wallMs));
  console.log(
    `host boot (process start -> oRPC ready): cold ${cold?.bootMs.toFixed(1)} ms, second fastest warm ${secondFastest(warmMs).toFixed(1)} ms, warm median ${median(warmMs).toFixed(1)} ms over ${warm.length} runs, spawn-to-ready wall ${wallMs.toFixed(1)} ms`,
  );
  console.log(
    `samples: ${samples.map((sample) => sample.bootMs.toFixed(1)).join(", ")}`,
  );
  const figures = bootFigures({ coldMs: cold?.bootMs ?? 0, warmMs });
  for (const { name, value } of figures) {
    recordPerfFigure({
      name: `Host process boot: ${name} (of ${String(RUNS)} runs)`,
      value,
    });
  }
  const broken = brokenFigures(figures);
  for (const figure of broken) {
    console.error(`host boot: ${figure}`);
  }
  if (broken.length > 0) {
    process.exitCode = 1;
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}

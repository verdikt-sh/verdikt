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
  bootChecks,
  bootFailures,
  median,
  secondFastest,
} from "./boot-verdict.js";

const RUNS = Number(process.env.VERDIKT_BOOT_RUNS ?? 7);
const BUDGET_MS = Number(process.env.VERDIKT_HOST_BOOT_BUDGET_MS ?? 150);
const WARM_MEDIAN_CEILING_MS = 250;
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
    `host boot (process start -> oRPC ready): cold ${cold?.bootMs.toFixed(1)} ms, second fastest warm ${secondFastest(warmMs).toFixed(1)} ms (budget ${BUDGET_MS} ms), warm median ${median(warmMs).toFixed(1)} ms (ceiling ${WARM_MEDIAN_CEILING_MS} ms) over ${warm.length} runs, spawn-to-ready wall ${wallMs.toFixed(1)} ms`,
  );
  console.log(
    `samples: ${samples.map((sample) => sample.bootMs.toFixed(1)).join(", ")}`,
  );
  const measured = { coldMs: cold?.bootMs ?? 0, warmMs };
  const limits = {
    budgetMs: BUDGET_MS,
    medianCeilingMs: WARM_MEDIAN_CEILING_MS,
  };
  for (const { name, value, limit } of bootChecks(measured, limits)) {
    recordPerfFigure({
      name: `Host process boot: ${name} (of ${String(RUNS)} runs)`,
      value,
      budget: limit,
    });
  }
  const failures = bootFailures(measured, limits);
  for (const failure of failures) {
    console.error(`host boot: ${failure}`);
  }
  if (failures.length > 0) {
    process.exitCode = 1;
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}

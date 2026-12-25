import { existsSync } from "node:fs";

import { checkStart, logsFolder, logTails } from "./lib/start-check.js";

const READY_WITHIN_MS = 120_000;
const STOP_WITHIN_MS = 20_000;

const [productName, command] = process.argv.slice(2);
if (productName === undefined || command === undefined) {
  throw new Error("usage: start-check <product name> <executable>");
}
if (!process.env.CI) {
  throw new Error(
    "start-check starts a shipped build on the data of whoever runs it, so it runs in the CI only",
  );
}
const logs = logsFolder({ productName, platform: process.platform });
if (existsSync(logs)) {
  throw new Error(`${productName} has already run on this machine: ${logs}`);
}
const { problem } = await checkStart({
  command,
  logs,
  readyWithinMs: READY_WITHIN_MS,
  stopWithinMs: STOP_WITHIN_MS,
});
if (problem === null) {
  console.log(`${productName} started and reached its ready state`);
} else {
  console.error(`${productName}: ${problem}\n${logTails(logs)}`);
  process.exitCode = 1;
}

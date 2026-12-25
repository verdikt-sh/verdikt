import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  checkStart,
  logsFolder,
  missingSigns,
  READY_SIGNS,
  type StartResult,
} from "./start-check.js";

const LONG_MS = 60_000;

let logs: string;

beforeEach(() => {
  logs = mkdtempSync(join(tmpdir(), "start-check-"));
});

afterEach(() => {
  rmSync(logs, { recursive: true, force: true });
});

function check(
  script: string,
  { readyWithinMs = LONG_MS, stopWithinMs = LONG_MS } = {},
): Promise<StartResult> {
  const log = `const log = (...signs) => require("node:fs").appendFileSync(${JSON.stringify(join(logs, "main.log"))}, signs.map((msg) => JSON.stringify({ msg }) + "\\n").join(""));`;
  return checkStart({
    command: process.execPath,
    args: ["-e", `${log}\n${script}`],
    logs,
    readyWithinMs,
    stopWithinMs,
  });
}

const STAYS = "setInterval(() => undefined, 1000);";
const SIGNS = READY_SIGNS.map((sign) => JSON.stringify(sign)).join(", ");

describe("the check that a build starts", () => {
  it("passes once the host, the pty process and the page are ready, then stops the app", async () => {
    await expect(check(`log(${SIGNS}); ${STAYS}`)).resolves.toEqual({
      problem: null,
    });
  });

  it("passes and kills an app that does not stop when asked", async () => {
    await expect(
      check(`process.on("SIGTERM", () => undefined); log(${SIGNS}); ${STAYS}`, {
        stopWithinMs: 100,
      }),
    ).resolves.toEqual({ problem: null });
  });

  it("refuses an app that ends before it is ready", async () => {
    await expect(check(`log("host ready"); process.exit(3);`)).resolves.toEqual(
      { problem: "the app ended on its own (code 3)" },
    );
  });

  it("refuses an app that is not ready in time, and names what is missing", async () => {
    writeFileSync(
      join(logs, "main.log"),
      '{"msg":"host ready"}\n{"msg":"pty process ready"}\n',
    );

    const { problem } = await check(STAYS, { readyWithinMs: 100 });

    expect(problem).toContain('never said "gave the page a host port"');
    expect(problem).not.toContain('"host ready"');
  });

  it("refuses a program that is not there", async () => {
    const { problem } = await checkStart({
      command: join(logs, "nothing-here"),
      logs,
      readyWithinMs: LONG_MS,
      stopWithinMs: LONG_MS,
    });

    expect(problem).toContain("did not start");
  });

  it("reads the signs from whole log entries only", () => {
    expect(missingSigns("")).toEqual([...READY_SIGNS]);
    expect(missingSigns('host ready\n{"msg":"the host ready"}\n[]\n1')).toEqual(
      [...READY_SIGNS],
    );
  });

  it("looks for the logs where each platform keeps them", () => {
    const app = { productName: "Verdikt Beta", home: "/home/me" };

    expect(logsFolder({ ...app, platform: "darwin" })).toBe(
      "/home/me/Library/Logs/Verdikt Beta",
    );
    expect(logsFolder({ ...app, platform: "linux" })).toBe(
      "/home/me/.config/Verdikt Beta/logs",
    );
  });
});

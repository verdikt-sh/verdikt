import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { exhaustiveRunOf } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  replayCommand,
  writeReport,
} from "@repo/core/test-utils/oracle-report";
import { afterEach, describe, expect, it } from "vitest";

describe("exhaustiveRunOf", () => {
  it("asks for nothing in a default run", () => {
    expect(exhaustiveRunOf({})).toBeNull();
    expect(
      exhaustiveRunOf({
        VERDIKT_ORACLE_SECONDS: "5",
        VERDIKT_ORACLE_RUNS: "9",
      }),
    ).toBeNull();
  });

  it("runs a minute with pruning when nothing else is asked", () => {
    expect(exhaustiveRunOf({ VERDIKT_ORACLE_EXHAUSTIVE: "1" })).toEqual({
      limits: { depth: null, histories: null, milliseconds: 60_000 },
      prunes: true,
      reportDir: null,
      replay: null,
    });
  });

  it("takes the limits it is given and no other", () => {
    expect(
      exhaustiveRunOf({
        VERDIKT_ORACLE_EXHAUSTIVE: "1",
        VERDIKT_ORACLE_DEPTH: "4",
        VERDIKT_ORACLE_PRUNING: "off",
        VERDIKT_ORACLE_REPORT_DIR: "/reports",
      }),
    ).toEqual({
      limits: { depth: 4, histories: null, milliseconds: null },
      prunes: false,
      reportDir: "/reports",
      replay: null,
    });
  });

  it.each([
    { VERDIKT_ORACLE_DEPTH: "four" },
    { VERDIKT_ORACLE_SECONDS: "0" },
    { VERDIKT_ORACLE_PRUNING: "no" },
    { VERDIKT_ORACLE_EXHAUSTIVE: "yes" },
    { VERDIKT_ORACLE_REPLAY: '{"start":"a"}' },
  ])("refuses %j rather than run something else", (env) => {
    expect(() =>
      exhaustiveRunOf({ VERDIKT_ORACLE_EXHAUSTIVE: "1", ...env }),
    ).toThrow("VERDIKT_ORACLE_");
  });

  it("replays the sequence of a replay command alone", () => {
    const replay = {
      oracle: "a counter",
      start: "a user's start",
      actions: ["up", "down"],
    };
    const command = replayCommand(replay, "src/counter.spec.ts");
    const quoted = /VERDIKT_ORACLE_REPLAY='(.*)' pnpm/u.exec(command)?.[1];

    expect(command).toContain("src/counter.spec.ts");
    expect(
      exhaustiveRunOf({
        VERDIKT_ORACLE_REPLAY: quoted?.replaceAll(String.raw`'\''`, "'"),
      })?.replay,
    ).toEqual(replay);
  });
});

describe("writeReport", () => {
  const made: string[] = [];

  afterEach(async () => {
    for (const dir of made.splice(0)) await rm(dir, { recursive: true });
  });

  it("writes one file per oracle over the last one, creating the folder", async () => {
    const root = await mkdtemp(join(tmpdir(), "oracle-report-"));
    made.push(root);
    const dir = join(root, "night");

    await writeReport(dir, { oracle: "a counter, to 3", status: "running" });
    await writeReport(dir, { oracle: "a counter, to 3", status: "passed" });

    await expect(readdir(dir)).resolves.toEqual(["a-counter-to-3.json"]);
    await expect(
      readFile(join(dir, "a-counter-to-3.json"), "utf8").then(JSON.parse),
    ).resolves.toEqual({ oracle: "a counter, to 3", status: "passed" });
  });
});

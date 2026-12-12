import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  DiagnosticFilePort,
  DiagnosticLog,
} from "@repo/core/modules/problem-report/adapters/diagnostic-file/diagnostic-file.port";
import { FakeDiagnosticFileAdapter } from "@repo/core/modules/problem-report/adapters/diagnostic-file/fake-diagnostic-file.adapter";
import { NodeDiagnosticFileAdapter } from "@repo/core/modules/problem-report/adapters/diagnostic-file/node-diagnostic-file.adapter";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Bed {
  files: DiagnosticFilePort;
  log: (log: DiagnosticLog, lines: string[]) => Promise<void>;
  environment: (worktreePath: string, names: string[]) => Promise<void>;
}

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "verdikt-diagnostic-file-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function writeSettings(file: string, settings: unknown): Promise<void> {
  await mkdir(join(directory, ".claude"), { recursive: true });
  await writeFile(join(directory, ".claude", file), JSON.stringify(settings));
}

function overNode(): Bed {
  return {
    files: new NodeDiagnosticFileAdapter({ logsDir: directory }),
    log: (log, lines) =>
      writeFile(
        join(directory, `${log}.log`),
        lines.map((line) => `${line}\n`).join(""),
      ),
    environment: (_worktreePath, names) =>
      writeSettings("settings.json", {
        env: Object.fromEntries(names.map((name) => [name, "a value"])),
      }),
  };
}

function overFake(): Bed {
  const files = new FakeDiagnosticFileAdapter();
  return {
    files,
    log: async (log, lines) => void files.logs.set(log, lines),
    environment: async (worktreePath, names) =>
      void files.environments.set(worktreePath, names),
  };
}

describe.each([
  { name: "NodeDiagnosticFileAdapter", create: overNode },
  { name: "FakeDiagnosticFileAdapter", create: overFake },
])("$name keeps the diagnostic file port's contract", ({ create }) => {
  it("reads each log apart, oldest line first", async () => {
    const { files, log } = create();
    await log("main", ["one", "two"]);
    await log("host", ["three"]);

    expect(await files.tail("main")).toEqual(["one", "two"]);
    expect(await files.tail("host")).toEqual(["three"]);
  });

  it("reads no line of a log that is not there", async () => {
    expect(await create().files.tail("main")).toEqual([]);
  });

  it("names the variables a project sets, never their values", async () => {
    const { files, environment } = create();
    await environment(directory, ["FOO", "BAR"]);

    expect(await files.projectEnvironmentNames(directory)).toEqual([
      "FOO",
      "BAR",
    ]);
  });

  it("names no variable of a project that sets none", async () => {
    expect(await create().files.projectEnvironmentNames(directory)).toEqual([]);
  });
});

async function tailWithin(
  logsDir: string,
  maxBytes: number,
): Promise<readonly string[]> {
  return new NodeDiagnosticFileAdapter({
    logsDir,
    maxBytes,
  }).tail("host");
}

describe("NodeDiagnosticFileAdapter", () => {
  it("keeps the end of a long log, without the line it cut", async () => {
    await writeFile(join(directory, "host.log"), "first\nsecond\nthird\n");

    expect(await tailWithin(directory, 15)).toEqual(["second", "third"]);
    expect(await tailWithin(directory, 10)).toEqual(["third"]);
  });

  it("starts in the previous file when the log has just rotated", async () => {
    await writeFile(join(directory, "host.1.log"), "oldest\nolder\n");
    await writeFile(join(directory, "host.log"), "newest\n");

    expect(await tailWithin(directory, 100)).toEqual([
      "oldest",
      "older",
      "newest",
    ]);
    expect(await tailWithin(directory, 15)).toEqual(["older", "newest"]);
    expect(await tailWithin(directory, 7)).toEqual(["newest"]);
  });

  it("reads nothing when the app has no logs folder", async () => {
    const files = new NodeDiagnosticFileAdapter({ logsDir: null });

    expect(await files.tail("main")).toEqual([]);
  });

  it("fails when a log cannot be read", async () => {
    await mkdir(join(directory, "host.log"));

    await expect(tailWithin(directory, 100)).rejects.toThrow("EISDIR");
  });

  it("adds the project's own local settings, each name once", async () => {
    await writeSettings("settings.json", { env: { FOO: "1" } });
    await writeSettings("settings.local.json", { env: { FOO: "2", BAR: "3" } });

    expect(await overNode().files.projectEnvironmentNames(directory)).toEqual([
      "FOO",
      "BAR",
    ]);
  });

  it("says it cannot understand the settings, which is not naming nothing", async () => {
    await writeSettings("settings.json", { env: "FOO" });
    const { files } = overNode();

    await expect(files.projectEnvironmentNames(directory)).rejects.toThrow(
      /expected record/u,
    );

    await writeSettings("settings.json", {});
    await writeFile(join(directory, ".claude", "settings.local.json"), "{");

    await expect(files.projectEnvironmentNames(directory)).rejects.toThrow(
      SyntaxError,
    );
  });
});

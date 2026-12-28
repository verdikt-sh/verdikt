import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import type {
  CodexFiles,
  CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { FakeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/fake-codex.adapter";
import { NodeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/node-codex.adapter";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

interface Machine {
  port: CodexPort;
  codexCloses: (closing: {
    sessionId: string;
    files: CodexFiles;
    message: string;
  }) => Promise<void>;
  schemaOf: (sessionId: string, files: CodexFiles) => Promise<string | null>;
  prints: (script: string) => Promise<string>;
  close: () => Promise<void>;
}

async function readIfThere(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

async function realMachine(): Promise<Machine> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-codex-"));
  const bed = await bootRealProcessService();
  return {
    port: new NodeCodexAdapter(bed.service, { folder: join(root, "codex") }),
    prints: async (printed) => {
      const executable = join(root, "codex-program");
      await writeFile(executable, `#!/bin/sh\necho "${printed}"\n`, {
        mode: 0o755,
      });
      return executable;
    },
    codexCloses: ({ files, message }) => writeFile(files.messageFile, message),
    schemaOf: (_sessionId, { schemaFile }) => readIfThere(schemaFile),
    close: async () => {
      await bed.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function fakeMachine(): Promise<Machine> {
  const port = new FakeCodexAdapter();
  return Promise.resolve({
    port,
    prints: (printed) => {
      port.answersVersion(printed);
      return Promise.resolve("/fake/bin/codex");
    },
    codexCloses: ({ sessionId, message }) => {
      port.closesWith(sessionId, message);
      return Promise.resolve();
    },
    schemaOf: (sessionId) => Promise.resolve(port.schemaOf(sessionId)),
    close: () => Promise.resolve(),
  });
}

const MACHINES = [
  { name: "NodeCodexAdapter", open: realMachine },
  { name: "FakeCodexAdapter", open: fakeMachine },
];

describe.each(MACHINES)("CodexPort contract ($name)", ({ open }) => {
  const machines: Machine[] = [];

  afterEach(async () => {
    await Promise.all(machines.splice(0).map((each) => each.close()));
  });

  async function opened(): Promise<Machine> {
    const machine = await open();
    machines.push(machine);
    return machine;
  }

  it("writes the schema of a session and names a file of its own for each of the session's files", async () => {
    const machine = await opened();

    const files = await machine.port.writeSchema(
      "session-1",
      '{"type":"object"}',
    );
    const other = await machine.port.writeSchema("session-2", "{}");

    expect(await machine.schemaOf("session-1", files)).toBe(
      '{"type":"object"}',
    );
    expect(files.schemaFile).not.toBe(files.messageFile);
    expect([other.schemaFile, other.messageFile]).not.toContain(
      files.messageFile,
    );
  });

  it("reads no closing message before codex writes one", async () => {
    const { port } = await opened();
    await port.writeSchema("session-1", "{}");

    expect(await port.closingMessage("session-1")).toBeNull();
    expect(await port.closingMessage("session-never-started")).toBeNull();
  });

  it("reads the closing message codex wrote", async () => {
    const machine = await opened();
    const files = await machine.port.writeSchema("session-1", "{}");

    await machine.codexCloses({
      sessionId: "session-1",
      files,
      message: '{"reply":"Done."}',
    });

    expect(await machine.port.closingMessage("session-1")).toBe(
      '{"reply":"Done."}',
    );
  });

  it("discards both files of a session, quietly when they are gone already", async () => {
    const machine = await opened();
    const files = await machine.port.writeSchema("session-1", "{}");
    await machine.codexCloses({ sessionId: "session-1", files, message: "{}" });

    await machine.port.discard("session-1");
    await machine.port.discard("session-1");

    expect(await machine.port.closingMessage("session-1")).toBeNull();
    expect(await machine.schemaOf("session-1", files)).toBeNull();
  });

  it("discards what every session left, quietly when nothing is left", async () => {
    const machine = await opened();
    const first = await machine.port.writeSchema("session-1", "{}");
    const second = await machine.port.writeSchema("session-2", "{}");
    await machine.codexCloses({
      sessionId: "session-2",
      files: second,
      message: "{}",
    });

    await machine.port.discardLeftovers();
    await machine.port.discardLeftovers();

    expect(await machine.schemaOf("session-1", first)).toBeNull();
    expect(await machine.port.closingMessage("session-2")).toBeNull();
  });

  it("gives what the program prints as its version", async () => {
    const machine = await opened();
    const executable = await machine.prints("codex-cli 0.154.0");

    await expect(
      machine.port.printedVersion(executable, { timeoutMs: 5000 }),
    ).resolves.toBe("codex-cli 0.154.0");
    await expect(machine.port.stamp(executable)).resolves.not.toBeNull();
  });
});

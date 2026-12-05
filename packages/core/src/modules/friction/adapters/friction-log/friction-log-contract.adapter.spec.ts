import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FileFrictionLogAdapter } from "@repo/core/modules/friction/adapters/friction-log/file-friction-log.adapter";
import { FRICTION_LINE_MAX_BYTES } from "@repo/core/modules/friction/adapters/friction-log/friction-line.mapper";
import type { FrictionLogPort } from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import { InMemoryFrictionLogAdapter } from "@repo/core/modules/friction/adapters/friction-log/in-memory-friction-log.adapter";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import { afterEach, describe, expect, it } from "vitest";

const FRICTION: Friction = {
  id: "0193a3c2-7b1e-7c00-8000-000000000001",
  reportedAt: new Date("2026-12-05T09:12:03.120Z"),
  sentence: "pnpm test:one ignores the file filter",
  taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
  sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  orgId: null,
  owner: "0190a3c2-7b1e-7c00-8000-0000000000bb",
  repo: { name: "verdikt", remote: "github.com/verdikt-sh/verdikt" },
  model: "opus",
  claudeCodeVersion: "2.4.1",
};

const OTHER: Friction = {
  ...FRICTION,
  id: "0193a3c2-7b1e-7c00-8000-000000000002",
  sentence: "The lint doc does not say which rule failed — j'ai cherché",
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
  repo: { name: "verdikt", remote: null },
  claudeCodeVersion: null,
};

interface Log {
  port: FrictionLogPort;
  appendRaw: (text: string) => Promise<void>;
  close: () => Promise<void>;
}

async function fileLog(): Promise<Log> {
  const folder = await mkdtemp(join(tmpdir(), "verdikt-friction-log-"));
  const path = join(folder, "frictions.jsonl");
  return {
    port: new FileFrictionLogAdapter({ path }),
    appendRaw: (text) => appendFile(path, text),
    close: () => rm(folder, { recursive: true, force: true }),
  };
}

function inMemoryLog(): Promise<Log> {
  const port = new InMemoryFrictionLogAdapter();
  return Promise.resolve({
    port,
    appendRaw: (text) => {
      port.appendRaw(text);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "FileFrictionLogAdapter", open: fileLog },
  { name: "InMemoryFrictionLogAdapter", open: inMemoryLog },
])("$name", ({ open }) => {
  let log: Log;

  afterEach(async () => {
    await log.close();
  });

  it("reads nothing from an empty log", async () => {
    log = await open();

    await expect(log.port.readFrom(0, 10)).resolves.toEqual({
      entries: [],
      end: 0,
    });
  });

  it("reads back the frictions it appended, in order, each with where it ends", async () => {
    log = await open();
    await Promise.all([log.port.append(FRICTION), log.port.append(OTHER)]);

    const { entries, end } = await log.port.readFrom(0, 10);

    expect(entries.map((entry) => entry.friction)).toEqual([FRICTION, OTHER]);
    expect(entries[1]?.end).toBe(end);
    expect(entries[0]?.end).toBeLessThan(end);
  });

  it("reads on from where a read ended, no more than asked", async () => {
    log = await open();
    await log.port.append(FRICTION);
    await log.port.append(OTHER);

    const first = await log.port.readFrom(0, 1);
    const second = await log.port.readFrom(first.end, 1);
    const third = await log.port.readFrom(second.end, 1);

    expect(first.entries.map((entry) => entry.friction)).toEqual([FRICTION]);
    expect(second.entries.map((entry) => entry.friction)).toEqual([OTHER]);
    expect(third).toEqual({ entries: [], end: second.end });
  });

  it("gives an unreadable line as no friction, so a reader can step over it", async () => {
    log = await open();
    await log.appendRaw('{"v":1,"id":"half"}\nnot json\n');
    await log.port.append(FRICTION);

    const { entries } = await log.port.readFrom(0, 10);

    expect(entries.map((entry) => entry.friction)).toEqual([
      null,
      null,
      FRICTION,
    ]);
  });

  it("leaves a line still being written for the next read", async () => {
    log = await open();
    await log.port.append(FRICTION);
    await log.appendRaw('{"v":1,"id":"0193');

    const { entries, end } = await log.port.readFrom(0, 10);

    expect(entries.map((entry) => entry.friction)).toEqual([FRICTION]);
    expect(end).toBe(entries[0]?.end);
  });

  it("steps over a line too long to be a friction", async () => {
    log = await open();
    await log.appendRaw("x".repeat(FRICTION_LINE_MAX_BYTES));

    await expect(log.port.readFrom(0, 1)).resolves.toEqual({
      entries: [{ friction: null, end: FRICTION_LINE_MAX_BYTES }],
      end: FRICTION_LINE_MAX_BYTES,
    });
  });
});

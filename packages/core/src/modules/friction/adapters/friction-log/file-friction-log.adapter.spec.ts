import { mkdtemp, rm, stat, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FileFrictionLogAdapter } from "@repo/core/modules/friction/adapters/friction-log/file-friction-log.adapter";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FRICTION: Friction = {
  id: "0193a3c2-7b1e-7c00-8000-000000000001",
  reportedAt: new Date("2026-12-05T09:12:03.120Z"),
  sentence: "pnpm test:one ignores the file filter",
  taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
  sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  orgId: null,
  owner: "0190a3c2-7b1e-7c00-8000-0000000000bb",
  repo: { name: "verdikt", remote: null },
  model: "opus",
  agent: "claude",
  agentVersion: "2.4.1",
};

describe("FileFrictionLogAdapter", () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "verdikt-friction-log-"));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it("keeps the log readable by its user only, in a folder it makes", async () => {
    const path = join(folder, "data", "frictions.jsonl");

    await new FileFrictionLogAdapter({ path }).append(FRICTION);

    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });

  it("goes on appending after a write failed, and tells a read it cannot do", async () => {
    const blocking = join(folder, "data");
    await writeFile(blocking, "a file where the folder goes");
    const log = new FileFrictionLogAdapter({
      path: join(blocking, "frictions.jsonl"),
    });

    await expect(log.append(FRICTION)).rejects.toThrow(/EEXIST|ENOTDIR/u);
    await expect(log.readFrom(0, 1)).rejects.toThrow(/ENOTDIR/u);
    await rm(blocking);
    await log.append(FRICTION);

    await expect(log.readFrom(0, 1)).resolves.toMatchObject({
      entries: [{ friction: FRICTION }],
    });
  });

  it("loses only the friction a full disk or a crash cut short, not the next one", async () => {
    const path = join(folder, "frictions.jsonl");
    const log = new FileFrictionLogAdapter({ path });
    await log.append(FRICTION);
    await truncate(path, (await stat(path)).size - 20);

    await log.append(FRICTION);
    await log.append(FRICTION);

    const { entries } = await log.readFrom(0, 10);
    expect(entries.map(({ friction }) => friction)).toEqual([
      null,
      FRICTION,
      FRICTION,
    ]);
  });
});

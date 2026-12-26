import { setTimeout } from "node:timers/promises";

import {
  databaseResetOf,
  taskBedResetOf,
} from "@repo/core/test-utils/bed-reset";
import {
  bootScripts,
  type ScriptBed,
} from "@repo/core/test-utils/script-testing";
import { FAKE_GIT } from "@repo/core/test-utils/task-creation-testing";
import { wholeDatabaseOf } from "@repo/core/test-utils/whole-database";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("a bed reset", () => {
  let bed: ScriptBed;

  beforeEach(async () => {
    bed = await bootScripts();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function rowsIn(): Promise<Record<string, unknown[]>> {
    const db = wholeDatabaseOf(bed.module);
    const { rows: tables } = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(db);
    const found: Record<string, unknown[]> = {};
    for (const { name } of tables) {
      const { rows } = await sql`select * from ${sql.table(name)}`.execute(db);
      found[name] = rows;
    }
    return found;
  }

  it("puts every table back to what it held, whatever was written since", async () => {
    const before = await rowsIn();
    const reset = await databaseResetOf(bed.module);
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.turnTask({ index: 1, state: "off" });
    const written = await rowsIn();

    await reset();

    expect(written).not.toEqual(before);
    await expect(rowsIn()).resolves.toEqual(before);
  });

  it("lets the same task be written again after each reset", async () => {
    const reset = await databaseResetOf(bed.module);
    await bed.createTask({ index: 1, title: "Fix the login" });
    await reset();

    await bed.createTask({ index: 1, title: "Fix the login" });

    await expect(rowsIn()).resolves.toMatchObject({
      task: [expect.objectContaining({ title: "Fix the login" })],
    });
  });

  it("waits for what a task still starts in the background, so nothing lands after it", async () => {
    const before = await rowsIn();
    const reset = await databaseResetOf(bed.module);
    await bed.createTask({ index: 1, title: "Fix the login" });

    await reset();
    await setTimeout(50);

    await expect(rowsIn()).resolves.toEqual(before);
  });

  it("drops the branch of a worktree that is already gone", async () => {
    const reset = await taskBedResetOf(bed);
    const repository = { git: FAKE_GIT, root: "/code/platform" };
    const branches = await bed.git.branches(repository);
    await bed.git.addWorktree({
      ...repository,
      path: "/elsewhere/gone",
      branch: "gone",
      base: "main",
      create: true,
      force: false,
      lockReason: "a task",
    });
    await bed.git.unlockWorktree({ ...repository, path: "/elsewhere/gone" });
    await bed.git.removeWorktree({
      ...repository,
      path: "/elsewhere/gone",
      force: true,
    });

    await reset();

    await expect(bed.git.branches(repository)).resolves.toEqual(branches);
  });

  it("drops the worktrees the tasks had, so the next task gets their names", async () => {
    const reset = await taskBedResetOf(bed);
    const repository = { git: FAKE_GIT, root: "/code/platform" };
    const files = [...bed.disk.files.keys()];
    const taken = async (): Promise<unknown> => ({
      worktrees: await bed.git.worktrees(repository),
      branches: await bed.git.branches(repository),
    });
    const before = await taken();
    await bed.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(async () => {
      await expect(taken()).resolves.not.toEqual(before);
    });

    await reset();

    await expect(taken()).resolves.toEqual(before);
    expect([...bed.disk.files.keys()]).toEqual(files);
  });
});

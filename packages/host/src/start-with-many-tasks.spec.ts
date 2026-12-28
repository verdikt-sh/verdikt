import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  activitiesIn,
  costGapsIn,
  keepOneUnreadableActivity,
  queriesOfStart,
  recordedTasksIn,
  refuseOneActivity,
  type SeedStartInput,
  seedStart,
  startOn,
  type StartOptions,
} from "@repo/core/test-utils/start-testing";
import { HostModule } from "@repo/host/host.module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FEW = 10;
const MANY = 200;
const ADDED = (MANY - FEW) * 2;
const AT_MOST_PER_TASK = 0.2;
const SETTLES = { timeout: 30_000 };
const TOLD_TOGETHER = /"(?:picked_up_task|preference|task_activity)"/u;

function host(filename: string): StartOptions {
  return {
    module: HostModule.forRoot({
      env: {
        VERDIKT_APP_VERSION: "9.9.9",
        VERDIKT_HOST_ADAPTERS: "fake",
        LOG_LEVEL: "error",
      },
      run: null,
      cipher: {
        encrypt: () => Promise.resolve(null),
        decrypt: () => Promise.resolve(null),
      },
      testServerFile: null,
    }),
    filename,
  };
}

function grownBetween(
  few: ReadonlyMap<string, number>,
  many: ReadonlyMap<string, number>,
): string[] {
  return [...many].flatMap(([query, count]) => {
    const perTask = (count - (few.get(query) ?? 0)) / ADDED;
    return perTask > AT_MOST_PER_TASK
      ? [`${perTask.toFixed(2)} per task added: ${query}`]
      : [];
  });
}

describe("a start with many tasks", { timeout: 60_000 }, () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "verdikt-start-"));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  async function seeded(seed: SeedStartInput): Promise<StartOptions> {
    const filename = join(folder, `${String(seed.tasks)}.db`);
    const empty = await startOn(host(filename));
    await empty.close();
    seedStart(filename, seed);
    return host(filename);
  }

  it("asks the database no more for each task added, on the first start and on the next", async () => {
    const few = await seeded({ tasks: FEW });
    const many = await seeded({ tasks: MANY });

    const grown = async (): Promise<string[]> =>
      grownBetween(
        (await queriesOfStart(few)).settled,
        (await queriesOfStart(many)).settled,
      );

    await expect(grown()).resolves.toEqual([]);
    expect(costGapsIn(many.filename)).toBe(MANY * 2);
    await expect(grown()).resolves.toEqual([]);
  });

  it("asks the database no more for each task left on before the page is served, and tells the board of them together behind it", async () => {
    const few = await seeded({ tasks: FEW, leftOn: true });
    const many = await seeded({ tasks: MANY, leftOn: true });

    const fewer = await queriesOfStart(few);
    const more = await queriesOfStart(many);

    expect(grownBetween(fewer.ready, more.ready)).toEqual([]);
    expect(
      grownBetween(fewer.settled, more.settled).filter((grown) =>
        TOLD_TOGETHER.test(grown),
      ),
    ).toEqual([]);
  });

  it("ends on the same activity when the host stopped before it had recorded every task", async () => {
    const { module, filename } = await seeded({ tasks: MANY });
    const cut = await startOn({ module, filename });
    await cut.close();
    const recorded = activitiesIn(filename).length;

    const next = await startOn(host(filename));

    expect(recorded).toBeLessThan(MANY * 2);
    await vi.waitFor(() => {
      expect(activitiesIn(filename)).toEqual(
        Array.from({ length: MANY * 2 }, () => ({ sessions: 1, deleted: 0 })),
      );
    }, SETTLES);
    await next.close();
  });

  it("records the ninety-nine others of a batch when the stored activity of one cannot be read", async () => {
    const start = await seeded({ tasks: 50 });
    const unreadable = keepOneUnreadableActivity(start.filename);

    const app = await startOn(start);

    await vi.waitFor(() => {
      expect(recordedTasksIn(start.filename)).toHaveLength(99);
    }, SETTLES);
    await app.close();
    expect(recordedTasksIn(start.filename)).not.toContain(unreadable);
  });

  it("keeps the activity of every other task when one cannot be written", async () => {
    const start = await seeded({ tasks: FEW });
    refuseOneActivity(start.filename);

    const app = await startOn(start);

    await vi.waitFor(() => {
      expect(activitiesIn(start.filename)).toHaveLength(FEW * 2 - 1);
    }, SETTLES);
    await app.close();
  });
});

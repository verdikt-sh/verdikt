import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { ScriptRunRepository } from "@repo/core/modules/script/database/script-run/script-run.repository";
import {
  SCRIPT_RUN_REPOSITORY,
  type ScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import { SCRIPT_DB } from "@repo/core/modules/script/database/script.tables";
import { ScriptRunAggregate } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(SCRIPT_DB),
    { provide: SCRIPT_RUN_REPOSITORY, useClass: ScriptRunRepository },
  ],
})
class ScriptRunFixtureModule {}

const OPENED = new Date("2026-11-15T10:00:00.000Z");
const STARTED = new Date("2026-11-15T10:00:01.000Z");
const ENDED = new Date("2026-11-15T10:00:10.200Z");

function run(index: number): ScriptRunAggregate {
  return ScriptRunAggregate.open({
    taskId: `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`,
    script: "launch",
    at: OPENED,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "ScriptRunRepository, on SQLite only: the script_run table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let runs: ScriptRunRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [ScriptRunFixtureModule],
      }));
      runs = module.get<symbol, ScriptRunRepositoryPort>(SCRIPT_RUN_REPOSITORY);
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps how a run ended, with its dates and its log", async () => {
      const failed = run(1);
      failed.start({ fingerprint: "abc", at: STARTED });
      failed.fail({
        failure: "exit",
        exitCode: 127,
        signal: null,
        pathSeen: "/usr/bin:/bin",
        log: { lines: [{ n: 4, stream: "err", text: "boom" }], dropped: 4 },
        at: ENDED,
      });

      await runs.save(failed);
      const found = await runs.getById(failed.id);

      expect(found).toMatchObject({
        id: `${failed.taskId}:launch`,
        taskId: failed.taskId,
        script: "launch",
        status: "failed",
        failure: "exit",
        exitCode: 127,
        signal: null,
        fingerprint: "abc",
        startedAt: STARTED,
        endedAt: ENDED,
        pathSeen: "/usr/bin:/bin",
        log: { lines: [{ n: 4, stream: "err", text: "boom" }], dropped: 4 },
        createdAt: OPENED,
        updatedAt: ENDED,
      });
    });

    it("overwrites a run that starts again, and finds the runs waiting for trust and those running", async () => {
      const first = run(1);
      const second = run(2);
      const third = run(3);
      third.start({ fingerprint: "def", at: STARTED });
      await runs.save([first, second, third]);
      first.start({ fingerprint: "abc", at: STARTED });
      first.pass({ log: { lines: [], dropped: 0 }, at: ENDED });
      await runs.save(first);

      const waiting = await runs.findWaiting();
      const running = await runs.findRunning();
      const all = await runs.findAll();

      expect(waiting.map((found) => found.id)).toEqual([second.id]);
      expect(running.map((found) => found.id)).toEqual([third.id]);
      expect(all.map((found) => [found.id, found.status])).toEqual([
        [first.id, "passed"],
        [second.id, "waiting"],
        [third.id, "running"],
      ]);
      expect(all[0]?.exitCode).toBe(0);
      await runs.save([]);
    });

    it("moves the date of a run under way without writing its log again", async () => {
      const started = run(1);
      started.start({ fingerprint: "abc", at: STARTED });
      await runs.save(started);

      await runs.stillRuns(started.id, ENDED);

      const stored = await runs.getById(started.id);
      expect(stored?.updatedAt).toEqual(ENDED);
      expect(stored?.log).toEqual(started.log);
    });

    it("gives back the runs of a list that are stored, however long the list is", async () => {
      const waiting = run(1);
      const started = run(2);
      started.start({ fingerprint: "abc", at: STARTED });
      await runs.save([waiting, started, run(3)]);
      const unknown = Array.from(
        { length: 40_000 },
        (_, index) => `unknown-${String(index)}`,
      );

      const found = await runs.findByIds([started.id, ...unknown, waiting.id]);

      expect(new Map(found.map(({ id, status }) => [id, status]))).toEqual(
        new Map([
          [waiting.id, "waiting"],
          [started.id, "running"],
        ]),
      );
      await expect(runs.findByIds([])).resolves.toEqual([]);
    });

    it("keeps a declined run, and deletes it", async () => {
      const declined = run(1);
      declined.decline(STARTED);
      await runs.save(declined);
      expect((await runs.getById(declined.id))?.status).toBe("declined");
      expect(await runs.delete(declined)).toBe(true);
      expect(await runs.getById(declined.id)).toBeNull();
    });
  },
);

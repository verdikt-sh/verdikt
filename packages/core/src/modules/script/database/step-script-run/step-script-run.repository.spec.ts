import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { SCRIPT_DB } from "@repo/core/modules/script/database/script.tables";
import { StepScriptRunRepository } from "@repo/core/modules/script/database/step-script-run/step-script-run.repository";
import {
  STEP_SCRIPT_RUN_REPOSITORY,
  type StepScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/step-script-run/step-script-run.repository.port";
import { StepScriptRunAggregate } from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import {
  FlowRunSeedModule,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(SCRIPT_DB),
    { provide: STEP_SCRIPT_RUN_REPOSITORY, useClass: StepScriptRunRepository },
  ],
})
class StepScriptRunFixtureModule {}

const RUN_ID = "0190a3c2-7b1e-7c00-8000-00000000f10e";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const STARTED = new Date("2026-11-15T10:00:01.000Z");
const ENDED = new Date("2026-11-15T10:00:49.000Z");

function step(round: number, seq = 1): StepScriptRunAggregate {
  return StepScriptRunAggregate.open({
    runId: RUN_ID,
    seq,
    round,
    taskId: TASK_ID,
    script: "scripts/check.sh",
    at: STARTED,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "StepScriptRunRepository, on SQLite only: the step_script_run table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let runs: StepScriptRunRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [StepScriptRunFixtureModule, FlowRunSeedModule],
      }));
      runs = module.get<symbol, StepScriptRunRepositoryPort>(
        STEP_SCRIPT_RUN_REPOSITORY,
      );
      await seedFlowRun(module, { runId: RUN_ID, taskId: TASK_ID });
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps how a step script ended, with its log and its diff", async () => {
      const changed = step(1);
      changed.end({
        ending: "changed",
        exitCode: null,
        signal: null,
        pathSeen: null,
        missingCommand: null,
        log: { lines: [{ n: 0, stream: "err", text: "nope" }], dropped: 2 },
        diff: {
          added: 1,
          removed: 0,
          lines: [{ change: "added", before: null, after: 4, text: "rm -rf" }],
        },
        at: ENDED,
      });

      await runs.save(changed);
      const read = await runs.getById(`${RUN_ID}/1/1`);

      expect(read).toMatchObject({
        id: `${RUN_ID}/1/1`,
        status: "failed",
        ending: "changed",
        log: { lines: [{ n: 0, stream: "err", text: "nope" }], dropped: 2 },
        diff: { added: 1, removed: 0 },
        startedAt: STARTED,
        endedAt: ENDED,
      });
    });

    it("keeps the command a step script could not find and the PATH it ran with", async () => {
      const missing = step(1);
      missing.end({
        ending: "code",
        exitCode: 127,
        signal: null,
        pathSeen: "/usr/bin:/bin",
        missingCommand: "jq",
        log: { lines: [], dropped: 0 },
        diff: null,
        at: ENDED,
      });

      await runs.save(missing);

      expect(await runs.getById(`${RUN_ID}/1/1`)).toMatchObject({
        status: "failed",
        exitCode: 127,
        pathSeen: "/usr/bin:/bin",
        missingCommand: "jq",
      });
    });

    it("keeps the last start when a step script runs again in the same round", async () => {
      await runs.save(step(1));
      const again = StepScriptRunAggregate.open({
        runId: RUN_ID,
        seq: 1,
        round: 1,
        taskId: TASK_ID,
        script: "scripts/check.sh",
        at: ENDED,
      });

      await runs.save(again);

      expect((await runs.getById(`${RUN_ID}/1/1`))?.startedAt).toEqual(ENDED);
    });

    it("finds the last round of a step and the ones still running", async () => {
      const first = step(1);
      first.end({
        ending: "code",
        exitCode: 0,
        signal: null,
        pathSeen: null,
        missingCommand: null,
        log: { lines: [], dropped: 0 },
        diff: null,
        at: ENDED,
      });
      await runs.save([first, step(2)]);

      const last = await runs.lastOf({ runId: RUN_ID, seq: 1 });
      const running = await runs.findRunning();

      expect(last?.round).toBe(2);
      expect(running.map((run) => run.id)).toEqual([`${RUN_ID}/1/2`]);
      expect(await runs.lastOf({ runId: RUN_ID, seq: 2 })).toBeNull();
    });

    it("finds the last round of each step a run played, in the order it played them", async () => {
      await runs.save([step(1, 4), step(2, 4), step(1, 2), step(3, 2)]);

      const last = await runs.ofRun(RUN_ID);

      expect(last.map((run) => run.id)).toEqual([
        `${RUN_ID}/2/3`,
        `${RUN_ID}/4/2`,
      ]);
      expect(await runs.ofRun("0190a3c2-7b1e-7c00-8000-00000000ffff")).toEqual(
        [],
      );
    });

    it("deletes a step script run", async () => {
      await runs.save(step(1));

      expect(await runs.delete(step(1))).toBe(true);
      expect(await runs.findAll()).toEqual([]);
    });
  },
);

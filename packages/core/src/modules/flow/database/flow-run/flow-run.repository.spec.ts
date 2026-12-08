import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { FlowRunRepository } from "@repo/core/modules/flow/database/flow-run/flow-run.repository";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FLOW_DB } from "@repo/core/modules/flow/database/flow.tables";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(FLOW_DB),
    { provide: FLOW_RUN_REPOSITORY, useClass: FlowRunRepository },
  ],
})
class FlowRunFixtureModule {}

const AT = new Date("2026-12-03T10:00:00.123Z");
const LATER = new Date("2026-12-03T10:05:00.456Z");

function run(index: number, at = AT): FlowRunAggregate {
  return FlowRunAggregate.start({
    sessionId: `0190a3c2-7b1e-7c00-9000-${String(index).padStart(12, "0")}`,
    ref: { level: "project", repoPath: "/code/a:b platform", name: "ship" },
    snapshot: {
      name: "ship",
      argument: "add a button",
      steps: [
        {
          skill: "research",
          args: null,
          transition: "goes-on",
          model: "haiku",
          effort: "high",
        },
        {
          skill: "implement",
          args: null,
          transition: "waits",
          model: "opus",
          effort: "max",
        },
        {
          skill: "review",
          args: null,
          transition: "waits",
          model: "opus",
          effort: "max",
        },
      ],
    },
    at,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "FlowRunRepository, on SQLite only: the flow_run table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let runs: FlowRunRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [FlowRunFixtureModule],
      }));
      runs = module.get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back a saved flow run with its flow, its snapshot and its dates", async () => {
      await runs.save(run(1));

      await expect(runs.getById(run(1).sessionId)).resolves.toEqual(run(1));
    });

    it("writes the session a run handed over to, with the run of that session, and gives it back", async () => {
      const saved = run(1);
      await runs.save(saved);
      const nextId = run(2).sessionId;

      const next = saved.signalDone(0, { sessionId: nextId, at: LATER });
      await runs.save(next === null ? [saved] : [saved, next]);

      const found = await runs.getById(saved.sessionId);
      expect(found?.stepIndex).toBe(0);
      expect(found?.nextSessionId).toBe(nextId);
      expect(found?.updatedAt).toEqual(LATER);
      const handedTo = await runs.getById(nextId);
      expect(handedTo?.stepIndex).toBe(1);
      expect(handedTo?.nextSessionId).toBeNull();
      expect(handedTo).toEqual(next);
    });

    it("takes a handed-over run back", async () => {
      const saved = run(1);
      const next = saved.signalDone(0, {
        sessionId: run(2).sessionId,
        at: LATER,
      });
      await runs.save(next === null ? [saved] : [saved, next]);

      saved.takeBack(run(2).sessionId, LATER);
      await runs.save(saved);

      await expect(runs.getById(saved.sessionId)).resolves.toMatchObject({
        nextSessionId: null,
      });
    });

    it("lists every run, the oldest first, and deletes one", async () => {
      await runs.save([run(2, LATER), run(1)]);

      expect((await runs.findAll()).map((found) => found.sessionId)).toEqual([
        run(1).sessionId,
        run(2).sessionId,
      ]);
      await expect(runs.delete(run(1))).resolves.toBe(true);
      await expect(runs.delete(run(1))).resolves.toBe(false);
      await expect(runs.getById(run(1).sessionId)).resolves.toBeNull();
    });
  },
);

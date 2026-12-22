import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { FLOW_DB } from "@repo/core/modules/flow/database/flow.tables";
import { NewFlowRepository } from "@repo/core/modules/flow/database/new-flow/new-flow.repository";
import {
  NEW_FLOW_REPOSITORY,
  type NewFlowRepositoryPort,
} from "@repo/core/modules/flow/database/new-flow/new-flow.repository.port";
import { NewFlowAggregate } from "@repo/core/modules/flow/domain/new-flow/new-flow.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import {
  FlowRunSeedModule,
  seedTasks,
} from "@repo/core/test-utils/script-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(FLOW_DB),
    { provide: NEW_FLOW_REPOSITORY, useClass: NewFlowRepository },
  ],
})
class NewFlowFixtureModule {}

const AT = new Date("2026-12-01T10:00:00.000Z");

const ASKED = NewFlowAggregate.of({
  flowId: "project:/repos/api:release-notes",
  name: "release-notes",
  path: ".verdikt/flows/release-notes.yaml",
  request: "Write the release notes",
  taskId: "0193f5a0-7c1e-7a00-8000-000000000001",
  sessionId: "0193f5a0-7c1e-7a00-8000-000000000002",
  at: AT,
});

const WRITTEN_BY_HAND = NewFlowAggregate.of({
  flowId: "personal::triage",
  name: "triage",
  path: "~/.verdikt/flows/triage.yaml",
  request: null,
  taskId: null,
  sessionId: null,
  at: AT,
});

describe.runIf(testDatabaseKind() === "sqlite")(
  "NewFlowRepository, on SQLite only: the new_flow table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let flows: NewFlowRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [NewFlowFixtureModule, FlowRunSeedModule],
      }));
      await seedTasks(module, [
        "0193f5a0-7c1e-7a00-8000-000000000001",
        "0193f5a0-7c1e-7a00-8000-000000000003",
      ]);
      flows = module.get<symbol, NewFlowRepositoryPort>(NEW_FLOW_REPOSITORY);
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the new flows as they were kept, written by Claude or by hand", async () => {
      await flows.save([ASKED, WRITTEN_BY_HAND]);

      await expect(flows.findAll()).resolves.toEqual([WRITTEN_BY_HAND, ASKED]);
      await expect(flows.getById(ASKED.id)).resolves.toEqual(ASKED);
    });

    it("keeps the last one asked under a flow id", async () => {
      await flows.save(WRITTEN_BY_HAND);
      const asked = NewFlowAggregate.of({
        flowId: WRITTEN_BY_HAND.id,
        name: WRITTEN_BY_HAND.name,
        path: WRITTEN_BY_HAND.path,
        request: "Triage the new issues",
        taskId: "0193f5a0-7c1e-7a00-8000-000000000003",
        sessionId: "0193f5a0-7c1e-7a00-8000-000000000004",
        at: AT,
      });
      await flows.save(asked);

      await expect(flows.findAll()).resolves.toEqual([asked]);
    });

    it("forgets a new flow once deleted", async () => {
      await flows.save(ASKED);

      await expect(flows.delete(ASKED)).resolves.toBe(true);
      await expect(flows.delete(ASKED)).resolves.toBe(false);
      await expect(flows.getById(ASKED.id)).resolves.toBeNull();
    });
  },
);

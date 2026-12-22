import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { FlowChangeRepository } from "@repo/core/modules/flow/database/flow-change/flow-change.repository";
import {
  FLOW_CHANGE_REPOSITORY,
  type FlowChangeRepositoryPort,
} from "@repo/core/modules/flow/database/flow-change/flow-change.repository.port";
import { FLOW_DB } from "@repo/core/modules/flow/database/flow.tables";
import { FlowChangeAggregate } from "@repo/core/modules/flow/domain/flow-change/flow-change.aggregate";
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
    { provide: FLOW_CHANGE_REPOSITORY, useClass: FlowChangeRepository },
  ],
})
class FlowChangeFixtureModule {}

const AT = new Date("2026-12-01T10:00:00.000Z");

const SHIP = FlowChangeAggregate.of({
  flowId: "project:/repos/api:ship",
  taskId: "0193f5a0-7c1e-7a00-8000-000000000001",
  sessionId: "0193f5a0-7c1e-7a00-8000-000000000002",
  before: "steps:\n  - skill: implement\n",
  at: AT,
});

describe.runIf(testDatabaseKind() === "sqlite")(
  "FlowChangeRepository, on SQLite only: the flow_change table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let changes: FlowChangeRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [FlowChangeFixtureModule, FlowRunSeedModule],
      }));
      await seedTasks(module, [
        "0193f5a0-7c1e-7a00-8000-000000000001",
        "0193f5a0-7c1e-7a00-8000-000000000003",
      ]);
      changes = module.get<symbol, FlowChangeRepositoryPort>(
        FLOW_CHANGE_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the change asked of a flow, with the file as it was before", async () => {
      await changes.save(SHIP);

      await expect(changes.getById(SHIP.id)).resolves.toEqual(SHIP);
      await expect(changes.findAll()).resolves.toEqual([SHIP]);
    });

    it("keeps only the last change asked of a flow", async () => {
      await changes.save(SHIP);
      const again = FlowChangeAggregate.of({
        flowId: SHIP.id,
        taskId: "0193f5a0-7c1e-7a00-8000-000000000003",
        sessionId: "0193f5a0-7c1e-7a00-8000-000000000004",
        before: null,
        at: new Date("2026-12-02T10:00:00.000Z"),
      });
      await changes.save(again);

      await expect(changes.findAll()).resolves.toEqual([again]);
    });

    it("forgets a change once deleted", async () => {
      await changes.save(SHIP);

      await expect(changes.delete(SHIP)).resolves.toBe(true);
      await expect(changes.getById(SHIP.id)).resolves.toBeNull();
    });
  },
);

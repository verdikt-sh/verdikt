import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { FlowConversationRepository } from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository";
import {
  FLOW_CONVERSATION_REPOSITORY,
  type FlowConversationRepositoryPort,
} from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository.port";
import { FLOW_DB } from "@repo/core/modules/flow/database/flow.tables";
import { FlowConversationAggregate } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";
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
    {
      provide: FLOW_CONVERSATION_REPOSITORY,
      useClass: FlowConversationRepository,
    },
  ],
})
class FlowConversationFixtureModule {}

const AT = new Date("2026-12-01T10:00:00.000Z");

const SHIP = FlowConversationAggregate.of({
  kind: "flow",
  repoId: null,
  flowId: "project:/repos/api:ship",
  taskId: "0193f5a0-7c1e-7a00-8000-000000000001",
  sessionId: "0193f5a0-7c1e-7a00-8000-000000000002",
  flowName: "ship",
  level: "project",
  path: ".verdikt/flows/ship.yaml",
  request: "Add a review",
  purpose: "change",
  before: "steps:\n  - skill: implement\n",
  writtenAt: AT,
  at: AT,
});

describe.runIf(testDatabaseKind() === "sqlite")(
  "FlowConversationRepository, on SQLite only: the flow_conversation table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let conversations: FlowConversationRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [FlowConversationFixtureModule, FlowRunSeedModule],
      }));
      await seedTasks(module, [
        "0193f5a0-7c1e-7a00-8000-000000000001",
        "0193f5a0-7c1e-7a00-8000-000000000003",
      ]);
      conversations = module.get<symbol, FlowConversationRepositoryPort>(
        FLOW_CONVERSATION_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back a conversation, with the file as it was before", async () => {
      await conversations.save(SHIP);

      await expect(conversations.getById(SHIP.taskId)).resolves.toEqual(SHIP);
    });

    it("gives back a conversation on a tool, with the repo of its tool", async () => {
      const tool = FlowConversationAggregate.of({
        kind: "tool",
        repoId: "0193f5a0-7c1e-7a00-8000-0000000000a1",
        taskId: SHIP.taskId,
        sessionId: SHIP.sessionId,
        flowId: "clients/search",
        flowName: "clients/search",
        level: "project",
        path: ".verdikt/tools/clients/search",
        request: "Find a client",
        purpose: "new",
        before: null,
        writtenAt: null,
        at: AT,
      });
      await conversations.save(tool);

      await expect(conversations.getById(tool.taskId)).resolves.toEqual(tool);
    });

    it("keeps every conversation of a flow, the latest first", async () => {
      const again = FlowConversationAggregate.of({
        kind: "flow",
        repoId: null,
        flowId: SHIP.flowId,
        flowName: "ship",
        level: "project",
        path: ".verdikt/flows/ship.yaml",
        request: "Add a judge",
        purpose: "change",
        taskId: "0193f5a0-7c1e-7a00-8000-000000000003",
        sessionId: "0193f5a0-7c1e-7a00-8000-000000000004",
        before: null,
        writtenAt: null,
        at: new Date("2026-12-02T10:00:00.000Z"),
      });
      await conversations.save([SHIP, again]);

      await expect(conversations.findAll()).resolves.toEqual([again, SHIP]);
    });

    it("keeps the time its file was first seen", async () => {
      const asked = FlowConversationAggregate.of({
        kind: "flow",
        repoId: null,
        taskId: SHIP.taskId,
        sessionId: SHIP.sessionId,
        flowId: SHIP.flowId,
        flowName: "ship",
        level: "project",
        path: SHIP.path,
        request: SHIP.request,
        purpose: "new",
        before: null,
        writtenAt: null,
        at: AT,
      });
      await conversations.save(asked);

      expect(asked.fileSeen(AT)).toBe(true);
      await conversations.save(asked);

      const kept = await conversations.getById(SHIP.taskId);
      expect(kept?.writtenAt).toEqual(AT);
      expect(kept?.fileSeen(AT)).toBe(false);
    });

    it("forgets a conversation once deleted", async () => {
      await conversations.save(SHIP);

      await expect(conversations.delete(SHIP)).resolves.toBe(true);
      await expect(conversations.getById(SHIP.taskId)).resolves.toBeNull();
    });
  },
);

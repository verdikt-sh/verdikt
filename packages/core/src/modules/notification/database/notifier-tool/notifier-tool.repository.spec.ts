import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { NOTIFICATION_DB } from "@repo/core/modules/notification/database/notification.tables";
import { NotifierToolRepository } from "@repo/core/modules/notification/database/notifier-tool/notifier-tool.repository";
import {
  NOTIFIER_TOOL_REPOSITORY,
  type NotifierToolRepositoryPort,
} from "@repo/core/modules/notification/database/notifier-tool/notifier-tool.repository.port";
import { NotifierToolAggregate } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(NOTIFICATION_DB),
    {
      provide: NOTIFIER_TOOL_REPOSITORY,
      useClass: NotifierToolRepository,
    },
  ],
})
class NotifierToolFixtureModule {}

const AT = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-02T10:00:00.000Z");

describe.runIf(testDatabaseKind() === "sqlite")(
  "NotifierToolRepository, on SQLite only: the notifier_tool table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let tools: NotifierToolRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [NotifierToolFixtureModule],
      }));
      tools = module.get<symbol, NotifierToolRepositoryPort>(
        NOTIFIER_TOOL_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back each tool as it was kept, the first added first", async () => {
      const second = NotifierToolAggregate.add({ name: "a/later", at: LATER });
      const first = NotifierToolAggregate.add({ name: "phone/notify", at: AT });
      first.choose({ event: "comment", isOn: true, at: LATER });
      first.change(
        { sends: "always", replies: true, mutedRepos: ["a-repo"] },
        LATER,
      );
      await tools.save([second, first]);

      const kept = await tools.findAll();

      expect(kept.map(({ name }) => name)).toEqual(["phone/notify", "a/later"]);
      expect(kept[0]).toMatchObject({
        settings: {
          sends: "always",
          answers: true,
          replies: true,
          mutedRepos: ["a-repo"],
        },
        eventChanges: { comment: true },
        createdAt: AT,
        updatedAt: LATER,
      });
    });

    it("replaces a tool kept before, and removes it once", async () => {
      const tool = NotifierToolAggregate.add({ name: "phone/notify", at: AT });
      await tools.save(tool);
      tool.change({ answers: false }, LATER);
      await tools.save(tool);

      expect((await tools.getById("phone/notify"))?.settings.answers).toBe(
        false,
      );
      expect(await tools.delete(tool)).toBe(true);
      expect(await tools.delete(tool)).toBe(false);
      expect(await tools.getById("phone/notify")).toBeNull();
    });
  },
);

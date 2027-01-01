import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { DEVICE_STORAGE_DB } from "@repo/core/modules/device-storage/database/device-storage.tables";
import { SendRulesRepository } from "@repo/core/modules/device-storage/database/send-rules/send-rules.repository";
import {
  SEND_RULES_REPOSITORY,
  type SendRulesRepositoryPort,
} from "@repo/core/modules/device-storage/database/send-rules/send-rules.repository.port";
import { SendRulesAggregate } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(DEVICE_STORAGE_DB),
    { provide: SEND_RULES_REPOSITORY, useClass: SendRulesRepository },
  ],
})
class SendRulesFixtureModule {}

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-000000000002";
const READ_AT = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-02T10:00:00.000Z");

function rulesOf(orgId: string): SendRulesAggregate {
  return SendRulesAggregate.of({
    orgId,
    read: {
      rules: [
        { kind: "side", rule: "required" },
        { kind: "a-later-kind", rule: "never" },
      ],
      full: ["conversations"],
      revision: 3,
    },
    at: READ_AT,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "SendRulesRepository, on SQLite only: the send_rules table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let kept: SendRulesRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [SendRulesFixtureModule],
      }));
      kept = module.get<symbol, SendRulesRepositoryPort>(SEND_RULES_REPOSITORY);
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the rules of an organisation as they were kept, a kind it does not know included", async () => {
      await kept.save([rulesOf(OTHER_ORG), rulesOf(ORG)]);

      await expect(kept.getById(ORG)).resolves.toEqual(rulesOf(ORG));
      await expect(kept.findAll()).resolves.toEqual([
        rulesOf(ORG),
        rulesOf(OTHER_ORG),
      ]);
    });

    it("keeps the last rules read of an organisation alone", async () => {
      await kept.save(rulesOf(ORG));
      const next = rulesOf(ORG).followed(
        { rules: [], full: [], revision: 4 },
        LATER,
      );
      if (next === null) throw new Error("the rules did not change");
      await kept.save(next);

      await expect(kept.findAll()).resolves.toEqual([next]);
      expect(next.createdAt).toEqual(READ_AT);
    });

    it("deletes the rules of an organisation once", async () => {
      await kept.save(rulesOf(ORG));

      await expect(kept.delete(rulesOf(ORG))).resolves.toBe(true);
      await expect(kept.delete(rulesOf(ORG))).resolves.toBe(false);
      await expect(kept.getById(ORG)).resolves.toBeNull();
    });

    it("keeps nothing of an empty list", async () => {
      await kept.save([]);

      await expect(kept.findAll()).resolves.toEqual([]);
    });
  },
);

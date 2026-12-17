import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CLAUDE_ACCOUNT_DB } from "@repo/core/modules/claude-account/database/claude-account.tables";
import { ClaudeAccountRepository } from "@repo/core/modules/claude-account/database/claude-account/claude-account.repository";
import {
  CLAUDE_ACCOUNT_REPOSITORY,
  type ClaudeAccountRepositoryPort,
} from "@repo/core/modules/claude-account/database/claude-account/claude-account.repository.port";
import { ClaudeAccountAggregate } from "@repo/core/modules/claude-account/domain/claude-account/claude-account.aggregate";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(CLAUDE_ACCOUNT_DB),
    { provide: CLAUDE_ACCOUNT_REPOSITORY, useClass: ClaudeAccountRepository },
  ],
})
class ClaudeAccountFixtureModule {}

const WORK = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const PERSONAL = "0193f5a0-7c1e-7a00-8000-0000000000a2";
const FIRST = new Date("2026-12-16T10:00:00.000Z");
const SECOND = new Date("2026-12-16T11:00:00.000Z");

function shapeOf(account: ClaudeAccountAggregate | null) {
  return account === null
    ? null
    : {
        id: account.id,
        name: account.name,
        email: account.email,
        plan: account.plan,
        addedAt: account.addedAt.toISOString(),
      };
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "ClaudeAccountRepository, on SQLite only: the claude_account table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let accounts: ClaudeAccountRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [ClaudeAccountFixtureModule],
      }));
      accounts = module.get<symbol, ClaudeAccountRepositoryPort>(
        CLAUDE_ACCOUNT_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back a saved Claude account as it was kept", async () => {
      await accounts.save(
        ClaudeAccountAggregate.add({ id: WORK, name: "Work", at: FIRST }),
      );

      expect(shapeOf(await accounts.getById(WORK))).toStrictEqual({
        id: WORK,
        name: "Work",
        email: null,
        plan: null,
        addedAt: FIRST.toISOString(),
      });
      expect(await accounts.getById(PERSONAL)).toBeNull();
    });

    it("lists the Claude accounts in the order they were added", async () => {
      await accounts.save([
        ClaudeAccountAggregate.add({
          id: PERSONAL,
          name: "Personal",
          at: SECOND,
        }),
        ClaudeAccountAggregate.add({ id: WORK, name: "Work", at: FIRST }),
      ]);

      const listed = await accounts.findAll();

      expect(listed.map((account) => account.name)).toStrictEqual([
        "Work",
        "Personal",
      ]);
    });

    it("keeps nothing when given no Claude account to save", async () => {
      await accounts.save([]);

      expect(await accounts.findAll()).toStrictEqual([]);
    });

    it("keeps a new name over the old one", async () => {
      const account = ClaudeAccountAggregate.add({
        id: WORK,
        name: "Work",
        at: FIRST,
      });
      await accounts.save(account);
      account.rename("Client", SECOND);

      await accounts.save(account);

      expect((await accounts.getById(WORK))?.name).toBe("Client");
      expect(await accounts.findAll()).toHaveLength(1);
    });

    it("deletes a Claude account, and tells when there was none to delete", async () => {
      const account = ClaudeAccountAggregate.add({
        id: WORK,
        name: "Work",
        at: FIRST,
      });
      await accounts.save(account);

      expect(await accounts.delete(account)).toBe(true);
      expect(await accounts.getById(WORK)).toBeNull();
      expect(await accounts.delete(account)).toBe(false);
    });
  },
);

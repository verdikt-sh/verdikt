import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { REPO_DB } from "@repo/core/modules/repo/database/repo.tables";
import { RepoRepository } from "@repo/core/modules/repo/database/repo/repo.repository";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoAggregate } from "@repo/core/modules/repo/domain/repo/repo.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(REPO_DB),
    { provide: REPO_REPOSITORY, useClass: RepoRepository },
  ],
})
class RepoFixtureModule {}

const ADDED = new Date("2026-11-14T10:00:00.123Z");

function repo(id: string, root: string): RepoAggregate {
  return RepoAggregate.add({
    id: `0190a3c2-7b1e-7c00-8000-00000000000${id}`,
    root,
    at: ADDED,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "RepoRepository, on SQLite only: the repo table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let repos: RepoRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [RepoFixtureModule],
      }));
      repos = module.get<symbol, RepoRepositoryPort>(REPO_REPOSITORY);
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back a saved repo by its id and by its root", async () => {
      const saved = repo("1", "/code/platform");
      await repos.save(saved);

      const byId = await repos.getById(saved.id);
      const byRoot = await repos.findByRoot("/code/platform");

      expect(byId?.name).toBe("platform");
      expect(byId?.createdAt).toEqual(ADDED);
      expect(byRoot?.id).toBe(saved.id);
      await expect(repos.findByRoot("/code/other")).resolves.toBeNull();
      await expect(repos.getById("unknown")).resolves.toBeNull();
    });

    it("keeps the branch chosen to start from, over a repo saved before it", async () => {
      const saved = repo("1", "/code/platform");
      await repos.save(saved);
      saved.startFrom("refs/heads/fix/typo", ADDED);
      await repos.save(saved);

      const found = await repos.getById(saved.id);

      expect(found?.startRef).toBe("refs/heads/fix/typo");
    });

    it("lists the repos by name", async () => {
      await repos.save([repo("1", "/code/widget"), repo("2", "/code/docs")]);

      expect((await repos.findAll()).map((found) => found.name)).toEqual([
        "docs",
        "widget",
      ]);
    });

    it("refuses a second repo with the same root", async () => {
      await repos.save(repo("1", "/code/platform"));

      await expect(repos.save(repo("2", "/code/platform"))).rejects.toThrow(
        /UNIQUE/,
      );
    });

    it("deletes a repo", async () => {
      await repos.save(repo("1", "/code/platform"));

      await expect(repos.delete(repo("1", "/code/platform"))).resolves.toBe(
        true,
      );
      await expect(repos.findAll()).resolves.toEqual([]);
    });
  },
);

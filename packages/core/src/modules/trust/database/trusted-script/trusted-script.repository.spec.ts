import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { TRUST_DB } from "@repo/core/modules/trust/database/trust.tables";
import { TrustedScriptRepository } from "@repo/core/modules/trust/database/trusted-script/trusted-script.repository";
import {
  TRUSTED_SCRIPT_REPOSITORY,
  type TrustedScriptRepositoryPort,
} from "@repo/core/modules/trust/database/trusted-script/trusted-script.repository.port";
import { TrustedScriptAggregate } from "@repo/core/modules/trust/domain/trusted-script/trusted-script.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(TRUST_DB),
    { provide: TRUSTED_SCRIPT_REPOSITORY, useClass: TrustedScriptRepository },
  ],
})
class TrustedScriptFixtureModule {}

const ROOT = "/code/platform";

function version(index: number, script = "launch"): TrustedScriptAggregate {
  return TrustedScriptAggregate.approve({
    id: `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`,
    root: ROOT,
    script,
    fingerprint: `fingerprint-${String(index)}`,
    content: `echo ${String(index)}\n`,
    at: new Date(Date.UTC(2026, 10, 15, 10, 0, index)),
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "TrustedScriptRepository, on SQLite only: the trusted_script table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let versions: TrustedScriptRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [TrustedScriptFixtureModule],
      }));
      versions = module.get<symbol, TrustedScriptRepositoryPort>(
        TRUSTED_SCRIPT_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps an approved version with its content, newest first", async () => {
      await versions.approve([version(1)], 20);
      await versions.approve([version(2)], 20);

      const found = await versions.findByRoot(ROOT);

      expect(found.map((kept) => kept.content)).toEqual([
        "echo 2\n",
        "echo 1\n",
      ]);
      expect(found[0]?.createdAt).toEqual(version(2).createdAt);
    });

    it("drops the oldest versions of the same script past the count it keeps, and leaves other scripts alone", async () => {
      await versions.approve([version(1, "teardown")], 2);
      for (const index of [2, 3, 4]) {
        await versions.approve([version(index)], 2);
      }

      const found = await versions.findByRoot(ROOT);

      expect(found.map((kept) => [kept.script, kept.content])).toEqual([
        ["launch", "echo 4\n"],
        ["launch", "echo 3\n"],
        ["teardown", "echo 1\n"],
      ]);
    });

    it("keeps several versions at once, each script with its own count", async () => {
      await versions.approve(
        [version(1), version(2), version(3), version(1, "teardown")],
        2,
      );
      await versions.approve([], 2);

      const found = await versions.findByRoot(ROOT);

      expect(found.map((kept) => [kept.script, kept.content])).toEqual([
        ["launch", "echo 3\n"],
        ["launch", "echo 2\n"],
        ["teardown", "echo 1\n"],
      ]);
    });

    it("refreshes the date of bytes approved again, under their first id", async () => {
      await versions.approve([version(1)], 20);
      const again = TrustedScriptAggregate.approve({
        id: "0190a3c2-7b1e-7c00-8000-0000000000ff",
        root: ROOT,
        script: "launch",
        fingerprint: "fingerprint-1",
        content: "echo 1\n",
        at: new Date(Date.UTC(2026, 10, 15, 11)),
      });

      await versions.approve([again], 20);

      const found = await versions.findAll();
      expect(found.map((kept) => [kept.id, kept.updatedAt])).toEqual([
        [version(1).id, again.updatedAt],
      ]);
    });

    it("finds the latest version of each script under each root, and no older one", async () => {
      const elsewhere = TrustedScriptAggregate.approve({
        id: "0190a3c2-7b1e-7c00-8000-0000000000fe",
        root: "/code/other",
        script: "launch",
        fingerprint: "fingerprint-other",
        content: "echo other\n",
        at: new Date(Date.UTC(2026, 10, 15, 11)),
      });
      await versions.save([
        version(1),
        version(2),
        version(3, "teardown"),
        elsewhere,
      ]);

      const latest = await versions.findLatestOfEachScript();

      expect(
        latest.map(({ root, script, id }) => ({ root, script, id })),
      ).toEqual([
        { root: "/code/other", script: "launch", id: elsewhere.id },
        { root: ROOT, script: "launch", id: version(2).id },
        { root: ROOT, script: "teardown", id: version(3).id },
      ]);
    });

    it("deletes every version of the scripts named under a root, and only those", async () => {
      const elsewhere = TrustedScriptAggregate.approve({
        id: "0190a3c2-7b1e-7c00-8000-0000000000fe",
        root: "/code/other",
        script: "launch",
        fingerprint: "fingerprint-other",
        content: "echo other\n",
        at: new Date(Date.UTC(2026, 10, 15, 11)),
      });
      await versions.save([
        version(1),
        version(2),
        version(3, "teardown"),
        elsewhere,
      ]);

      await versions.deleteScripts(ROOT, ["launch"]);
      await versions.deleteScripts(ROOT, []);

      expect(
        (await versions.findAll()).map((kept) => kept.id).toSorted(),
      ).toEqual([version(3).id, elsewhere.id].toSorted());
    });

    it("saves, finds by id and deletes a version", async () => {
      await versions.save([version(1), version(2)]);

      const found = await versions.getById(version(1).id);
      if (found === null) throw new Error("no version was kept");

      expect(found.fingerprint).toBe("fingerprint-1");
      expect(await versions.delete(found)).toBe(true);
      expect(await versions.getById(version(1).id)).toBeNull();
      await versions.save([]);
    });
  },
);

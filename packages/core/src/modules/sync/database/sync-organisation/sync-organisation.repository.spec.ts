import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { SyncOrganisationRepository } from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { SYNC_DB } from "@repo/core/modules/sync/database/sync.tables";
import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(SYNC_DB),
    {
      provide: SYNC_ORGANISATION_REPOSITORY,
      useClass: SyncOrganisationRepository,
    },
  ],
})
class SyncOrganisationFixtureModule {}

const ATTACHED_AT = new Date("2026-11-14T10:00:00.123Z");
const DETACHED_AT = new Date("2026-11-15T10:00:00.456Z");
const NORTHWIND = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-0000000000a1",
};
const CONTOSO = { ...NORTHWIND, orgId: "0193f5a0-7c1e-7a00-8000-000000000002" };

function attach(
  identity: typeof NORTHWIND,
  clientId: string,
): SyncOrganisationAggregate {
  return SyncOrganisationAggregate.attach({
    ...identity,
    clientId,
    at: ATTACHED_AT,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "SyncOrganisationRepository, on SQLite only: the sync_organisation table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let organisations: SyncOrganisationRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [SyncOrganisationFixtureModule],
      }));
      organisations = module.get<symbol, SyncOrganisationRepositoryPort>(
        SYNC_ORGANISATION_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("finds nothing attached on a Mac that never joined an organisation", async () => {
      await expect(organisations.findAttached()).resolves.toEqual([]);
      await expect(organisations.find(NORTHWIND)).resolves.toBeNull();
    });

    it("reads back the organisation it attached, by its write identity, by its client and as the attached one", async () => {
      const attached = attach(NORTHWIND, "client-1");
      await organisations.save(attached);

      const found = (await organisations.findAttached()).at(0);

      expect([found?.orgId, found?.owner]).toEqual([
        NORTHWIND.orgId,
        NORTHWIND.owner,
      ]);
      expect(found?.clientId).toBe("client-1");
      expect(found?.stage).toBe("restamping");
      await expect(organisations.find(NORTHWIND)).resolves.toEqual(found);
      await expect(organisations.getById("client-1")).resolves.toEqual(found);
    });

    it("keeps the client id and the counters when the same write identity attaches again", async () => {
      const first = attach(NORTHWIND, "client-1");
      first.restamped(ATTACHED_AT, { tasks: 0, documents: 0 });
      first.detach(DETACHED_AT);
      await organisations.save(first);

      const again = await organisations.find(NORTHWIND);
      again?.reattach(DETACHED_AT);
      if (again !== null) {
        await organisations.save(again);
      }

      const found = (await organisations.findAttached()).at(0);
      expect(found?.clientId).toBe("client-1");
      expect(found?.stage).toBe("restamping");
      expect(found?.detachedAt).toEqual(DETACHED_AT);
      await expect(organisations.findAll()).resolves.toHaveLength(1);
    });

    it.each([
      ["from nothing", null],
      ["from the time it left", DETACHED_AT],
    ])(
      "keeps the position of an upload %s across a save, and forgets it once the upload finished",
      async (_name, since) => {
        const organisation = attach(NORTHWIND, "client-1");
        if (since !== null) {
          organisation.restamped(ATTACHED_AT, { tasks: 0, documents: 0 });
          organisation.uploadFinished(ATTACHED_AT);
          organisation.detach(since);
          organisation.reattach(since);
        }
        organisation.restamped(ATTACHED_AT, { tasks: 42, documents: 0 });
        organisation.pageUploaded({
          position: {
            phase: "threads",
            after: { updatedAt: DETACHED_AT, id: "thread-1" },
          },
          lastMutationId: 42,
          sent: { tasks: 42, documents: 0 },
          at: DETACHED_AT,
        });
        await organisations.save(organisation);

        const found = (await organisations.findAttached()).at(0);
        expect(found?.upload).toEqual({
          since,
          phase: "threads",
          after: { updatedAt: DETACHED_AT, id: "thread-1" },
          tasks: { sent: 42, total: 42 },
          documents: { sent: 0, total: 0 },
        });
        expect(found?.lastMutationId).toBe(42);

        found?.uploadFinished(DETACHED_AT);
        if (found !== undefined) {
          await organisations.save(found);
        }
        const live = (await organisations.findAttached()).at(0);
        expect(live?.upload).toBeNull();
        expect(live?.stage).toBe("live");
      },
    );

    it("keeps one row per organisation, and only the attached one is found as such", async () => {
      const northwind = attach(NORTHWIND, "client-1");
      northwind.detach(DETACHED_AT);
      await organisations.save(northwind);
      await organisations.save(attach(CONTOSO, "client-2"));

      await expect(organisations.findAll()).resolves.toHaveLength(2);
      const found = (await organisations.findAttached()).at(0);
      expect(found?.orgId).toBe(CONTOSO.orgId);
      const kept = await organisations.find(NORTHWIND);
      expect(kept?.attached).toBe(false);
      expect(kept?.detachedAt).toEqual(DETACHED_AT);
    });

    it("keeps several attached organisations, and refuses a client id two organisations share", async () => {
      await organisations.save(attach(NORTHWIND, "client-1"));
      await organisations.save(attach(CONTOSO, "client-2"));

      const attached = await organisations.findAttached();
      expect(attached.map(({ orgId }) => orgId).toSorted()).toEqual(
        [NORTHWIND.orgId, CONTOSO.orgId].toSorted(),
      );
      const shared = attach(
        { ...CONTOSO, orgId: "0190a3c2-7b1e-7c00-8000-00000000c0ff" },
        "client-1",
      );
      await expect(organisations.save(shared)).rejects.toThrow(/UNIQUE/);
      await expect(organisations.findAll()).resolves.toHaveLength(2);
    });

    it("forgets an organisation it deletes", async () => {
      const attached = attach(NORTHWIND, "client-1");
      await organisations.save(attached);

      await expect(organisations.delete(attached)).resolves.toBe(true);

      await expect(organisations.findAll()).resolves.toEqual([]);
    });

    it("finds a leaving organisation only as leaving, and never lets a later save forget that it is leaving", async () => {
      const leaving = attach(NORTHWIND, "client-1");
      const stale = attach(NORTHWIND, "client-1");
      await organisations.save([leaving, attach(CONTOSO, "client-2")]);
      leaving.leave(DETACHED_AT);
      await organisations.save(leaving);

      await organisations.save(stale);

      await expect(organisations.findLeaving()).resolves.toEqual([
        expect.objectContaining({
          orgId: NORTHWIND.orgId,
          leavingAt: DETACHED_AT,
        }),
      ]);
      expect(
        (await organisations.findAttached()).map(({ orgId }) => orgId),
      ).toEqual([CONTOSO.orgId]);
      await expect(
        organisations.findAttachedTo(NORTHWIND.orgId),
      ).resolves.toBeNull();
      await expect(organisations.find(NORTHWIND)).resolves.toBeNull();
      await expect(
        organisations.findOfOrganisation(NORTHWIND.orgId),
      ).resolves.toEqual([expect.objectContaining({ clientId: "client-1" })]);
    });

    it("keeps a leaving organisation as its leave marked it when a run still under way saves the copy it read before", async () => {
      await organisations.save(attach(NORTHWIND, "client-1"));
      const readBefore = await organisations.findAttachedTo(NORTHWIND.orgId);
      const leaving = await organisations.findOfOrganisation(NORTHWIND.orgId);
      for (const row of leaving) {
        row.leave(DETACHED_AT);
      }
      await organisations.save(leaving);

      readBefore?.pulled(42, new Date("2026-11-15T10:00:01.000Z"));
      await organisations.save(readBefore ?? []);

      expect(readBefore?.attached).toBe(true);
      await expect(
        organisations.findOfOrganisation(NORTHWIND.orgId),
      ).resolves.toEqual(leaving);
    });
  },
);

import { CqrsModule, EventBus, ofType } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import {
  PREFERENCE_DB,
  type PreferenceDb,
} from "@repo/core/modules/preference/database/preference.tables";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  type FakeClockAdapter,
  type FakeLoggerAdapter,
  InMemoryDatabaseDialectAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const LATER = new Date("2026-11-14T12:00:00.000Z");

describe("PreferenceService", () => {
  let module: TestingModule;
  let logger: FakeLoggerAdapter;
  let clock: FakeClockAdapter;
  let preferences: PreferenceService;
  let db: PreferenceDb;

  beforeEach(async () => {
    ({ module, logger, clock } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      imports: [CqrsModule.forRoot(), CorePreferenceModule],
    }));
    await module.init();
    preferences = module.get(PreferenceService);
    db = module.get<symbol, PreferenceDb>(PREFERENCE_DB);
  });

  afterEach(async () => {
    await module.close();
  });

  function rows(): Promise<{ name: string; value: string }[]> {
    return db.selectFrom("preference").select(["name", "value"]).execute();
  }

  it("answers the default theme, System, while nothing is written", async () => {
    await expect(preferences.get("theme")).resolves.toBe("system");
    await expect(rows()).resolves.toEqual([]);
  });

  it("answers a pending first launch while nothing is written, and a done one once it is set", async () => {
    await expect(preferences.get("firstLaunch")).resolves.toBe("pending");
    await expect(rows()).resolves.toEqual([]);

    await preferences.set("firstLaunch", "done");

    await expect(preferences.get("firstLaunch")).resolves.toBe("done");
  });

  it("shares no load until the member says yes for a membership, and stops sharing once cleared", async () => {
    const sharing = {
      organisationId: "0195f0c4-5b7a-7000-8000-000000000001",
      memberId: "0195f0c4-5b7a-7000-8000-000000000002",
      since: "2026-11-14T10:00:00.000Z",
    };
    await expect(preferences.get("loadSharing")).resolves.toBeNull();

    await preferences.set("loadSharing", sharing);
    await expect(preferences.get("loadSharing")).resolves.toEqual(sharing);

    await preferences.set("loadSharing", null);
    await expect(preferences.get("loadSharing")).resolves.toBeNull();
    await expect(rows()).resolves.toEqual([]);
  });

  it("gives back the theme it was set to", async () => {
    await preferences.set("theme", "dark");

    await expect(preferences.get("theme")).resolves.toBe("dark");
  });

  it("writes no row for a preference set to its default", async () => {
    await preferences.set("theme", "system");

    await expect(rows()).resolves.toEqual([]);
  });

  it("deletes the row when a preference goes back to its default", async () => {
    await preferences.set("theme", "light");

    await preferences.set("theme", "system");

    await expect(rows()).resolves.toEqual([]);
    await expect(preferences.get("theme")).resolves.toBe("system");
  });

  it("keeps when a preference was first chosen and stamps each change", async () => {
    await preferences.set("theme", "light");
    clock.set(LATER);

    await preferences.set("theme", "dark");

    const row = await db
      .selectFrom("preference")
      .select(["created_at", "updated_at"])
      .executeTakeFirstOrThrow();
    expect(row.updated_at).toEqual(LATER);
    expect(row.created_at).not.toEqual(LATER);
  });

  it.each([
    ["a value no theme has", '{"v":1,"value":"purple"}'],
    ["text that is not JSON", "purple"],
    ["a version this code does not know", '{"v":7,"value":"purple"}'],
  ])(
    "answers the default for %s, reports it by name without the value, and leaves the row",
    async (_case, stored) => {
      await db
        .insertInto("preference")
        .values({
          name: "theme",
          value: stored,
          created_at: LATER,
          updated_at: LATER,
        })
        .execute();

      await expect(preferences.get("theme")).resolves.toBe("system");

      const errors = logger.entries.filter((entry) => entry.level === "error");
      expect(errors).toEqual([
        {
          level: "error",
          message: "a stored preference is unreadable, its default applies",
          fields: { context: "preference", name: "theme" },
        },
      ]);
      expect(JSON.stringify(errors)).not.toContain("purple");
      await expect(rows()).resolves.toEqual([{ name: "theme", value: stored }]);
    },
  );

  it("does not take a database that fails for a preference never set", async () => {
    await sql`drop table preference`.execute(db);

    await expect(preferences.get("theme")).rejects.toThrow(/no such table/u);
    expect(logger.messages("error")).toEqual([]);
  });

  it("announces every write, a return to the default included", async () => {
    const announced: string[] = [];
    module
      .get(EventBus)
      .pipe(ofType(PreferenceChangedEvent))
      .subscribe((event) => announced.push(event.name));

    await preferences.set("theme", "dark");
    await preferences.set("theme", "dark");
    await preferences.set("theme", "system");

    expect(announced).toEqual(["theme", "theme", "theme"]);
  });

  it("mints the local identity once when two callers ask for it together", async () => {
    const [first, second] = await Promise.all([
      preferences.localIdentity(LATER),
      preferences.localIdentity(LATER),
    ]);

    expect(second).toEqual(first);
    await expect(rows()).resolves.toHaveLength(1);
    await expect(preferences.get("localIdentity")).resolves.toEqual(first);
  });

  it("gives back the local identity already kept, without writing", async () => {
    const kept = {
      orgId: "0190a3c2-7b1e-7c00-8000-0000000000a1",
      owner: "0190a3c2-7b1e-7c00-8000-0000000000a2",
    };
    await preferences.set("localIdentity", kept);
    const before = await rows();

    await expect(preferences.localIdentity(LATER)).resolves.toEqual(kept);
    await expect(rows()).resolves.toEqual(before);
  });

  it("tries again after the local identity could not be written", async () => {
    await sql`create trigger refuse_preference before insert on preference begin select raise(abort, 'refused'); end`.execute(
      db,
    );

    await expect(preferences.localIdentity(LATER)).rejects.toThrow(/refused/u);

    await sql`drop trigger refuse_preference`.execute(db);
    const identity = await preferences.localIdentity(LATER);
    await expect(preferences.get("localIdentity")).resolves.toEqual(identity);
  });

  describe("the write identity of a row, by its organisation", () => {
    const NORTHWIND = {
      orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
      owner: "0193f5a0-7c1e-7a00-8000-000000000002",
    };
    const CONTOSO = {
      orgId: "0193f5a0-7c1e-7a00-8000-000000000003",
      owner: "0193f5a0-7c1e-7a00-8000-000000000004",
    };

    it("writes a Personal row under the local identity, even with organisations attached", async () => {
      await preferences.attachOrganisation(NORTHWIND);

      const personal = await preferences.writeIdentity(LATER, null);

      await expect(preferences.get("localIdentity")).resolves.toEqual(personal);
      expect(personal).not.toEqual(NORTHWIND);
    });

    it("writes a row of each attached organisation under that organisation's identity", async () => {
      await Promise.all([
        preferences.attachOrganisation(NORTHWIND),
        preferences.attachOrganisation(CONTOSO),
      ]);

      await expect(
        preferences.writeIdentity(LATER, NORTHWIND.orgId),
      ).resolves.toEqual(NORTHWIND);
      await expect(
        preferences.writeIdentity(LATER, CONTOSO.orgId),
      ).resolves.toEqual(CONTOSO);
    });

    it("names the attached organisations, once each, until they are detached", async () => {
      await expect(preferences.attachedOrganisations()).resolves.toEqual(
        new Set(),
      );
      await Promise.all([
        preferences.attachOrganisation(NORTHWIND),
        preferences.attachOrganisation(CONTOSO),
        preferences.attachOrganisation(NORTHWIND),
      ]);
      await expect(preferences.attachedOrganisations()).resolves.toEqual(
        new Set([NORTHWIND.orgId, CONTOSO.orgId]),
      );

      await Promise.all([
        preferences.detachOrganisation(NORTHWIND.orgId),
        preferences.detachOrganisation(NORTHWIND.orgId),
      ]);

      await expect(preferences.attachedOrganisations()).resolves.toEqual(
        new Set([CONTOSO.orgId]),
      );
    });

    it("attaches the next organisation after a write that failed", async () => {
      await sql`create trigger refuse_preference before insert on preference begin select raise(abort, 'refused'); end`.execute(
        db,
      );
      await expect(preferences.attachOrganisation(NORTHWIND)).rejects.toThrow(
        /refused/u,
      );
      await sql`drop trigger refuse_preference`.execute(db);

      await preferences.attachOrganisation(CONTOSO);

      await expect(preferences.attachedOrganisations()).resolves.toEqual(
        new Set([CONTOSO.orgId]),
      );
    });

    it("writes under the local identity for an organisation not attached, or detached", async () => {
      await preferences.attachOrganisation(NORTHWIND);
      await preferences.attachOrganisation(CONTOSO);
      const local = await preferences.localIdentity(LATER);

      await preferences.detachOrganisation(NORTHWIND.orgId);

      await expect(
        preferences.writeIdentity(LATER, NORTHWIND.orgId),
      ).resolves.toEqual(local);
      await expect(
        preferences.writeIdentity(LATER, CONTOSO.orgId),
      ).resolves.toEqual(CONTOSO);
      await expect(preferences.get("localIdentity")).resolves.toEqual(local);
    });
  });
});

describe("PreferenceService, with the first launch skipped", () => {
  let module: TestingModule;
  let logger: FakeLoggerAdapter;
  let preferences: PreferenceService;

  beforeEach(async () => {
    ({ module, logger } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      env: { VERDIKT_FIRST_LAUNCH: "skip" },
      imports: [CqrsModule.forRoot(), CorePreferenceModule],
    }));
    await module.init();
    preferences = module.get(PreferenceService);
    await module
      .get<symbol, PreferenceDb>(PREFERENCE_DB)
      .insertInto("preference")
      .values({
        name: "firstLaunch",
        value: '{"v":1,"value":"later"}',
        created_at: LATER,
        updated_at: LATER,
      })
      .execute();
  });

  afterEach(async () => {
    await module.close();
  });

  it("answers a first launch that is done without reading it", async () => {
    await expect(preferences.get("firstLaunch")).resolves.toBe("done");
    expect(logger.messages("error")).toEqual([]);
  });

  it("reads every other preference as stored", async () => {
    await preferences.set("theme", "dark");

    await expect(preferences.get("theme")).resolves.toBe("dark");
  });
});

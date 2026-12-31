import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";
const AT = "2026-11-14T10:00:00.000Z";

function migrationsBefore(name: string): typeof sqliteMigrations {
  return Object.fromEntries(
    Object.entries(sqliteMigrations).filter(([key]) => key < name),
  );
}

function organisation(orgId: string, attached: boolean) {
  return {
    org_id: orgId,
    owner: `${orgId.slice(0, -2)}a1`,
    client_id: `client-${orgId}`,
    attached: attached ? 1 : 0,
    stage: "live",
    last_mutation_id: 0,
    cursor: 0,
    created_at: AT,
    updated_at: AT,
  };
}

function changePrompt(
  request: string,
  path = ".verdikt/flows/change.yaml",
): string {
  return [
    "You are changing the Verdikt flow /change. The user asked:",
    "",
    ...request.split("\n").map((line) => `> ${line}`),
    "",
    `Files: ${path} and the scripts its steps run: none yet.`,
  ].join("\n");
}

function uploadSince(since: string | null): string {
  return JSON.stringify({
    v: 2,
    value: {
      since,
      tasks: { sent: 0, total: 0 },
      documents: { sent: 0, total: 0 },
    },
  });
}

function storedLabel(taskId: string, orgId: string) {
  return {
    task_id: taskId,
    key: "client",
    org_id: orgId,
    value: "Acme",
    origin_kind: "hand",
    set_by: "me",
    set_at: AT,
  };
}

function storedName(id: string, orgId: string) {
  return {
    id,
    org_id: orgId,
    key: "client",
    value: "Acme",
    set_by: "me",
    created_at: AT,
    updated_at: AT,
  };
}

function queuedLabel(taskId: string, orgId: string) {
  return {
    org_id: orgId,
    task_id: taskId,
    key: "client",
    member_id: "me",
    revision: 1,
    changed_at: AT,
  };
}

describe("the SQLite migrations, for several organisations (ADR-0183)", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("lets two organisations be attached at once", async () => {
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await db
      .insertInto("sync_organisation")
      .values([organisation(NORTHWIND, true), organisation(CONTOSO, true)])
      .execute();

    await expect(
      db.selectFrom("sync_organisation").select("org_id").execute(),
    ).resolves.toHaveLength(2);
  });

  it("marks no organisation as leaving after the update, and lets one be marked", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0056")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values(organisation(NORTHWIND, true))
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db.selectFrom("sync_organisation").select("leaving_at").execute(),
    ).resolves.toEqual([{ leaving_at: null }]);
    await db.updateTable("sync_organisation").set({ leaving_at: AT }).execute();
    await expect(
      db.selectFrom("sync_organisation").select("leaving_at").execute(),
    ).resolves.toEqual([{ leaving_at: AT }]);
  });

  it("queues the automations of every organisation joined for its server, signed out ones included, leaves the others here, and pulls every organisation again (ADR-0293)", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0081")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values([
        { ...organisation(NORTHWIND, true), cursor: 12 },
        organisation(CONTOSO, false),
      ])
      .execute();
    await db
      .insertInto("task_activity_outbox_target")
      .values({ org_id: NORTHWIND })
      .execute();
    const automation = (
      id: string,
      orgId: string,
      deletedAt: string | null,
    ) => ({
      id,
      org_id: orgId,
      owner: organisation(orgId, true).owner,
      name: id,
      flow_level: "project",
      flow_name: "report",
      repo_name: "platform",
      inputs: "{}",
      cron: "0 8 * * *",
      enabled: 1,
      checked_until: AT,
      created_at: AT,
      updated_at: AT,
      deleted_at: deletedAt,
    });
    await db
      .insertInto("automation")
      .values([
        automation("shared", NORTHWIND, null),
        automation("removed", NORTHWIND, AT),
        automation("signed-out", CONTOSO, null),
        automation("personal", "personal-space", null),
      ])
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("automation_outbox")
        .selectAll()
        .orderBy("automation_id")
        .execute(),
    ).resolves.toEqual([
      { org_id: NORTHWIND, automation_id: "shared", revision: 1 },
      { org_id: CONTOSO, automation_id: "signed-out", revision: 1 },
    ]);
    await expect(
      db.selectFrom("automation").select("device_id").distinct().execute(),
    ).resolves.toEqual([{ device_id: null }]);
    await expect(
      db.selectFrom("sync_organisation").select("cursor").distinct().execute(),
    ).resolves.toEqual([{ cursor: 0 }]);
  });

  describe("an automation changed since its organisation was last heard (ADR-0293)", () => {
    const BEFORE = "2026-11-14T08:00:00.000Z";
    const SINCE = "2026-11-14T09:00:00.000Z";
    const signedOut = {
      attached: 0,
      stage: "restamping",
      upload_phase: "tasks",
      upload_json: uploadSince(SINCE),
      detached_at: SINCE,
    };

    it.each([
      {
        name: "while signed out",
        state: signedOut,
        queued: ["changed", "removed"],
      },
      {
        name: "while signed out, by an app that kept no upload",
        state: { attached: 0, detached_at: SINCE },
        queued: ["changed", "removed"],
      },
      {
        name: "before an upload the app quit in, whatever its phase",
        state: {
          ...signedOut,
          attached: 1,
          stage: "uploading",
          upload_phase: "activities",
        },
        queued: ["changed", "removed"],
      },
      {
        name: "but not yet sent by that upload",
        state: {
          ...signedOut,
          attached: 1,
          stage: "uploading",
          upload_phase: "automations",
          upload_updated_at: AT,
          upload_id: "changed",
        },
        queued: ["removed"],
      },
      {
        name: "or at all, removed ones included, when the first upload never ended",
        state: { ...signedOut, upload_json: uploadSince(null) },
        queued: ["changed", "removed", "untouched"],
      },
      {
        name: "or at all in a first upload, which sends no removed one",
        state: {
          stage: "uploading",
          upload_phase: "comments",
          upload_json: uploadSince(null),
        },
        queued: ["changed", "untouched"],
      },
      ...["{oops", ""].map((unreadable) => ({
        name: `or at all when the upload reads '${unreadable}'`,
        state: { ...signedOut, upload_json: unreadable },
        queued: ["changed", "removed", "untouched"],
      })),
      { name: "and nothing of a live organisation", state: {}, queued: [] },
    ])("is queued $name", async ({ state, queued }) => {
      await new DatabaseMigrator(
        db,
        migrationsBefore("0102"),
      ).migrateToLatest();
      const mine = organisation(NORTHWIND, true);
      await db
        .insertInto("sync_organisation")
        .values({ ...mine, ...state })
        .execute();
      const automation = {
        org_id: NORTHWIND,
        owner: mine.owner,
        name: "Client report",
        flow_level: "project",
        flow_name: "report",
        repo_name: "platform",
        inputs: "{}",
        cron: "0 8 * * *",
        enabled: 1,
        checked_until: AT,
        created_at: BEFORE,
        updated_at: AT,
        deleted_at: null,
      };
      await db
        .insertInto("automation")
        .values([
          { ...automation, id: "changed" },
          { ...automation, id: "removed", deleted_at: AT },
          { ...automation, id: "untouched", updated_at: BEFORE },
          { ...automation, id: "theirs", owner: "another member" },
          { ...automation, id: "personal", org_id: "personal-space" },
        ])
        .execute();

      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      await expect(
        db
          .selectFrom("automation_outbox")
          .selectAll()
          .orderBy("automation_id")
          .execute(),
      ).resolves.toEqual(
        queued.map((id) => ({
          org_id: NORTHWIND,
          automation_id: id,
          revision: 1,
        })),
      );
      await expect(
        db.selectFrom("automation_outbox_target").selectAll().execute(),
      ).resolves.toEqual([{ org_id: NORTHWIND }]);
    });
  });

  it("leaves out an automation it knows was only received, and queues every other (ADR-0338)", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0102")).migrateToLatest();
    const received = "2026-11-14T10:00:01.000Z";
    const mine = organisation(NORTHWIND, true);
    await db
      .insertInto("sync_organisation")
      .values({
        ...mine,
        stage: "uploading",
        upload_phase: "markdown",
        upload_json: uploadSince(null),
      })
      .execute();
    const automation = {
      org_id: NORTHWIND,
      owner: mine.owner,
      name: "Client report",
      flow_level: "project",
      flow_name: "report",
      repo_name: "platform",
      inputs: "{}",
      cron: "0 8 * * *",
      enabled: 1,
      device_id: "another computer",
      checked_until: received,
      created_at: AT,
      updated_at: AT,
    };
    await db
      .insertInto("automation")
      .values([
        { ...automation, id: "received" },
        { ...automation, id: "runs here", device_id: null },
        {
          ...automation,
          id: "renamed here",
          updated_at: "2026-11-14T10:00:02.000Z",
        },
        { ...automation, id: "schedule changed here", updated_at: received },
        { ...automation, id: "started here" },
      ])
      .execute();
    await db
      .insertInto("automation_occurrence")
      .values({
        id: "run",
        automation_id: "started here",
        automation_name: "Client report",
        trigger: "manual",
        named_at: AT,
        state: "skipped",
        task_id: "task",
        approved: 0,
        created_at: AT,
        updated_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    const queued = await db
      .selectFrom("automation_outbox")
      .select("automation_id")
      .orderBy("automation_id")
      .execute();
    expect(queued.map((entry) => entry.automation_id)).toEqual([
      "renamed here",
      "runs here",
      "schedule changed here",
      "started here",
    ]);
  });

  it.each([
    {
      name: "of the member signed out only, when another one of the organisation is signed in",
      members: [
        { owner: "marie", attached: 0, detached_at: AT },
        { owner: "sam", attached: 1, detached_at: null },
      ],
    },
    {
      name: "of an organisation whose Leave is under way",
      members: [
        { owner: "marie", attached: 0, detached_at: AT, leaving_at: AT },
      ],
    },
  ])("queues the changes $name (ADR-0338)", async ({ members }) => {
    await new DatabaseMigrator(db, migrationsBefore("0102")).migrateToLatest();
    for (const member of members) {
      await db
        .insertInto("sync_organisation")
        .values({
          ...organisation(NORTHWIND, true),
          client_id: `client of ${member.owner}`,
          ...member,
        })
        .execute();
      for (const [id, updated_at] of [
        ["changed", AT],
        ["untouched", "2026-11-14T08:00:00.000Z"],
      ]) {
        await db
          .insertInto("automation")
          .values({
            id: `${member.owner} ${String(id)}`,
            org_id: NORTHWIND,
            owner: member.owner,
            name: "Client report",
            flow_level: "project",
            flow_name: "report",
            repo_name: "platform",
            inputs: "{}",
            cron: "0 8 * * *",
            enabled: 1,
            checked_until: AT,
            created_at: "2026-11-14T08:00:00.000Z",
            updated_at,
          })
          .execute();
      }
    }

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db.selectFrom("automation_outbox").selectAll().execute(),
    ).resolves.toEqual([
      { org_id: NORTHWIND, automation_id: "marie changed", revision: 1 },
    ]);
    await expect(
      db.selectFrom("automation_outbox_target").selectAll().execute(),
    ).resolves.toEqual([{ org_id: NORTHWIND }]);
  });

  it("leaves an automation that follows a schedule and its runs as they were, and takes one a tool starts", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0105")).migrateToLatest();
    const automation = {
      id: "scheduled",
      org_id: NORTHWIND,
      owner: "marie",
      name: "Client report",
      flow_level: "project",
      flow_name: "report",
      repo_name: "platform",
      inputs: "{}",
      cron: "0 8 * * *",
      enabled: 1,
      checked_until: AT,
      created_at: AT,
      updated_at: AT,
    };
    const run = {
      automation_id: "scheduled",
      automation_name: "Client report",
      trigger: "schedule",
      named_at: AT,
      state: "skipped",
      approved: 0,
      created_at: AT,
      updated_at: AT,
    };
    await db.insertInto("automation").values(automation).execute();
    await db
      .insertInto("automation_occurrence")
      .values([
        { ...run, id: "first", task_id: "first task" },
        { ...run, id: "second", task_id: "second task" },
      ])
      .execute();
    const rows = (table: "automation" | "automation_occurrence") =>
      db.selectFrom(table).selectAll().orderBy("id").execute();
    const automations = await rows("automation");
    const runs = await rows("automation_occurrence");

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(rows("automation")).resolves.toEqual(
      automations.map((row) => ({ ...row, trigger: null })),
    );
    await expect(rows("automation_occurrence")).resolves.toEqual(
      runs.map((row) => ({ ...row, event_id: null })),
    );
    await expect(
      db.selectFrom("automation_outbox").selectAll().execute(),
    ).resolves.toEqual([]);
    await db
      .insertInto("automation")
      .values({ ...automation, id: "triggered", trigger: "{}" })
      .execute();
  });

  it("reads again every organisation that holds an automation, whose trigger an older app may have dropped", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0105")).migrateToLatest();
    const [NEVER, DAILY] = ["0 0 30 2 *", "0 8 * * *"];
    for (const { org, owner = "marie", cron, deleted_at = null } of [
      { org: "triggered", cron: NEVER },
      { org: "scheduled", cron: DAILY },
      { org: "removed", cron: NEVER, deleted_at: AT },
      { org: "of another member", cron: NEVER, owner: "sam" },
    ]) {
      await db
        .insertInto("sync_organisation")
        .values({ ...organisation(org, true), owner: "marie", cursor: 7 })
        .execute();
      await db
        .insertInto("automation")
        .values({
          id: `automation ${org}`,
          org_id: org,
          owner,
          name: "Client report",
          flow_level: "project",
          flow_name: "report",
          repo_name: "platform",
          inputs: "{}",
          cron,
          enabled: 1,
          checked_until: AT,
          created_at: AT,
          updated_at: AT,
          deleted_at,
        })
        .execute();
    }

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("sync_organisation")
        .select(["org_id", "cursor"])
        .orderBy("org_id")
        .execute(),
    ).resolves.toEqual([
      { org_id: "of another member", cursor: 7 },
      { org_id: "removed", cursor: 7 },
      { org_id: "scheduled", cursor: 0 },
      { org_id: "triggered", cursor: 0 },
    ]);
  });

  it("keeps an event once for each automation, and starts one run at most for it", async () => {
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    const event = {
      event_key: "ticket-1",
      title: "A ticket is ready",
      at: AT,
      fields: "{}",
      state: "known",
      found_at: AT,
      last_seen_at: AT,
    };
    const run = {
      automation_name: "Fix tickets",
      trigger: "event",
      event_id: "event",
      named_at: AT,
      state: "queued",
      approved: 0,
      created_at: AT,
      updated_at: AT,
    };
    await db
      .insertInto("trigger_event")
      .values([
        { ...event, id: "event", automation_id: "one" },
        { ...event, id: "same for another", automation_id: "another" },
      ])
      .execute();
    await db
      .insertInto("automation_occurrence")
      .values({ ...run, id: "run", automation_id: "one", task_id: "task" })
      .execute();

    await expect(
      db
        .insertInto("trigger_event")
        .values({ ...event, id: "again", automation_id: "one" })
        .execute(),
    ).rejects.toThrow("UNIQUE");
    await expect(
      db
        .insertInto("automation_occurrence")
        .values({ ...run, id: "twice", automation_id: "one", task_id: "other" })
        .execute(),
    ).rejects.toThrow("UNIQUE");
  });

  it("knows which resend each cost exchange was last opened for (ADR-0324)", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0103")).migrateToLatest();
    const resentAt = "2026-11-14T09:00:00.000Z";
    const resent = JSON.stringify({
      v: 2,
      value: {
        since: null,
        tasks: { sent: 0, total: 0 },
        documents: { sent: 0, total: 0 },
        resends: {
          inARow: 1,
          startedAt: resentAt,
          owedAt: null,
          endedAt: null,
        },
      },
    });
    const exchanges = [
      {
        org_id: "missed",
        upload_json: resent,
        opened_at: "2026-11-14T08:00:00.000Z",
      },
      { org_id: "never resent", upload_json: uploadSince(null), opened_at: AT },
      { org_id: "opened since", upload_json: resent, opened_at: AT },
      { org_id: "unreadable", upload_json: "{oops", opened_at: AT },
    ];
    for (const { opened_at, ...sync } of exchanges) {
      const mine = {
        ...organisation(sync.org_id, true),
        owner: "me",
        ...sync,
      };
      await db.insertInto("sync_organisation").values(mine).execute();
      await db
        .insertInto("cost_exchange")
        .values({
          org_id: sync.org_id,
          member_id: "me",
          who: "me",
          cursor: 0,
          opened_at,
        })
        .execute();
    }

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("cost_exchange")
        .select(["org_id", "resent_at"])
        .orderBy("org_id")
        .execute(),
    ).resolves.toEqual([
      { org_id: "missed", resent_at: null },
      { org_id: "never resent", resent_at: null },
      { org_id: "opened since", resent_at: resentAt },
      { org_id: "unreadable", resent_at: null },
    ]);
  });

  it("queues the labels and the label names of every organisation joined, signed out ones included, and leaves those of Personal here (ADR-0319)", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0095")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values([
        { ...organisation(NORTHWIND, true), cursor: 12 },
        organisation(CONTOSO, false),
      ])
      .execute();
    await db
      .insertInto("task_label")
      .values([
        storedLabel("shared", NORTHWIND),
        storedLabel("signed-out", CONTOSO),
        storedLabel("personal", "personal-space"),
      ])
      .execute();
    await db
      .insertInto("known_label_name")
      .values([
        storedName("theirs", NORTHWIND),
        storedName("mine", "personal-space"),
      ])
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("task_label_outbox")
        .selectAll()
        .orderBy("task_id")
        .execute(),
    ).resolves.toEqual([
      queuedLabel("shared", NORTHWIND),
      queuedLabel("signed-out", CONTOSO),
    ]);
    await expect(
      db.selectFrom("known_label_name_outbox").selectAll().execute(),
    ).resolves.toEqual([{ org_id: NORTHWIND, name_id: "theirs", revision: 1 }]);
    await expect(
      db.selectFrom("label_outbox_target").selectAll().execute(),
    ).resolves.toHaveLength(2);
    await expect(
      db.selectFrom("sync_organisation").select("cursor").distinct().execute(),
    ).resolves.toEqual([{ cursor: 0 }]);
  });

  it("keeps the names of the tasks of other members, so their costs still say what they were for (ADR-0320)", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0095")).migrateToLatest();
    await db
      .insertInto("member_task")
      .values({
        id: "theirs",
        org_id: NORTHWIND,
        owner: "sam",
        title: "Shard the store",
        repo_name: "platform",
        state: "working",
        created_at: AT,
        updated_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db.selectFrom("shared_task_name").selectAll().execute(),
    ).resolves.toEqual([
      {
        task_id: "theirs",
        org_id: NORTHWIND,
        title: "Shard the store",
        repo_name: "platform",
      },
    ]);
  });

  it("pulls every organisation again from the start, so the documents of every kind an older app was not handed come down (ADR-0191)", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0059")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values([
        { ...organisation(NORTHWIND, true), cursor: 42 },
        { ...organisation(CONTOSO, false), cursor: 7 },
      ])
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db.selectFrom("sync_organisation").select("cursor").execute(),
    ).resolves.toEqual([{ cursor: 0 }, { cursor: 0 }]);
  });

  it("takes the current organisation from the organisation attached before the update", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0048")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values([organisation(CONTOSO, false), organisation(NORTHWIND, true)])
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("preference")
        .select("value")
        .where("name", "=", "currentOrganisation")
        .executeTakeFirst(),
    ).resolves.toEqual({
      value: JSON.stringify({ v: 1, value: NORTHWIND }),
    });
  });

  it("keeps the write identity of the attached organisation under its organisation", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0048")).migrateToLatest();
    const identity = { orgId: NORTHWIND, owner: CONTOSO };
    await db
      .insertInto("preference")
      .values({
        name: "organisationIdentity",
        value: JSON.stringify({ v: 1, value: identity }),
        created_at: AT,
        updated_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    const row = await db
      .selectFrom("preference")
      .select("value")
      .where("name", "=", "organisationIdentities")
      .executeTakeFirstOrThrow();
    expect(JSON.parse(row.value)).toEqual({
      v: 1,
      value: { [NORTHWIND]: identity },
    });
  });

  it("leaves the current organisation unset on a Mac attached to none", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0048")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values(organisation(CONTOSO, false))
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("preference")
        .select("value")
        .where("name", "=", "currentOrganisation")
        .executeTakeFirst(),
    ).resolves.toBeUndefined();
  });
});

const TASK = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const LATER = "2026-11-14T11:00:00.000Z";
const LATEST = "2026-11-14T12:00:00.000Z";

function session(id: string) {
  return {
    id,
    task_id: TASK,
    conversation_id: `conversation-${id}`,
    title: id,
    prompt: id,
    state: "off",
    status: "idle",
    marked_unread: 0,
    started: 1,
    model: "opus",
    effort: "high",
    permission_mode: "own",
    fast_mode: 0,
    last_active_at: AT,
    created_at: AT,
    updated_at: AT,
  };
}

function laterSession(id: string, over: object = {}) {
  return { ...session(id), created_at: LATER, ...over };
}

function taskRow(id: string) {
  return {
    id,
    org_id: NORTHWIND,
    owner: `${NORTHWIND.slice(0, -2)}a1`,
    title: "Add a button",
    repo_name: "platform",
    position: 1,
  };
}

function snapshotOf(skills: readonly string[]): string {
  return JSON.stringify({
    v: 2,
    value: {
      name: "ship",
      argument: "add a button",
      steps: skills.map((skill) => ({
        skill,
        args: null,
        transition: "goes-on",
        model: "opus",
        effort: "high",
      })),
    },
  });
}

interface ChainLink {
  sessionId: string;
  stepIndex: number;
  nextSessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

describe("the SQLite migrations of flow runs (ADR-0202)", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  async function chainOf(
    skills: readonly string[],
    links: readonly ChainLink[],
  ): Promise<void> {
    await new DatabaseMigrator(db, migrationsBefore("0061")).migrateToLatest();
    await db
      .insertInto("flow_run")
      .values(
        links.map((link) => ({
          session_id: link.sessionId,
          flow_ref: JSON.stringify({
            v: 1,
            value: {
              level: "project",
              repoPath: "/code/platform",
              name: "ship",
            },
          }),
          flow_snapshot: snapshotOf(skills),
          step_index: link.stepIndex,
          next_session_id: link.nextSessionId,
          created_at: link.createdAt,
          updated_at: link.updatedAt,
        })),
      )
      .execute();
  }

  async function runs() {
    return db.selectFrom("flow_run").selectAll().execute();
  }

  async function steps() {
    return db
      .selectFrom("flow_run_step")
      .selectAll()
      .orderBy("run_id")
      .orderBy("seq")
      .execute();
  }

  it("copies a chain still in progress into one waiting run, its id the session of its first step, with a step per session and the repeated skill's id suffixed", async () => {
    await chainOf(
      ["research", "implement", "implement", "review"],
      [
        {
          sessionId: "s0",
          stepIndex: 0,
          nextSessionId: "s1",
          createdAt: AT,
          updatedAt: LATER,
        },
        {
          sessionId: "s1",
          stepIndex: 1,
          nextSessionId: "s2",
          createdAt: LATER,
          updatedAt: LATEST,
        },
        {
          sessionId: "s2",
          stepIndex: 2,
          nextSessionId: null,
          createdAt: LATEST,
          updatedAt: LATEST,
        },
      ],
    );
    await db
      .insertInto("session")
      .values([session("s0"), session("s1"), session("s2")])
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(runs()).resolves.toEqual([
      {
        id: "s0",
        task_id: TASK,
        flow_name: "ship",
        flow_level: "project",
        flow_repo_path: "/code/platform",
        flow_source: null,
        flow_snapshot: snapshotOf([
          "research",
          "implement",
          "implement",
          "review",
        ]),
        status: "waiting",
        started_at: AT,
        ended_at: null,
        paused_at: null,
        kept_results: null,
        run_key: null,
        version: 1,
        parent_run_id: null,
        parent_seq: null,
        updated_at: LATEST,
      },
    ]);
    await expect(steps()).resolves.toEqual([
      {
        run_id: "s0",
        seq: 0,
        step_id: "research",
        round: 0,
        parent_seq: null,
        session_id: "s0",
        input_json: null,
        output_json: null,
        answer_json: null,
        status: "success",
        started_at: AT,
        ended_at: LATER,
        notify_failed_at: null,
        budget_reached_at: null,
        failure: null,
        start_commit: null,
        merge_json: null,
        workflow_run_id: null,
        workflow_session_id: null,
        attempt: 0,
        exit_code: null,
        signal: null,
        skipped_at: null,
        skipped_to: null,
      },
      {
        run_id: "s0",
        seq: 1,
        step_id: "implement",
        round: 0,
        parent_seq: null,
        session_id: "s1",
        input_json: null,
        output_json: null,
        answer_json: null,
        status: "success",
        started_at: LATER,
        ended_at: LATEST,
        notify_failed_at: null,
        budget_reached_at: null,
        failure: null,
        start_commit: null,
        merge_json: null,
        workflow_run_id: null,
        workflow_session_id: null,
        attempt: 0,
        exit_code: null,
        signal: null,
        skipped_at: null,
        skipped_to: null,
      },
      {
        run_id: "s0",
        seq: 2,
        step_id: "implement-2",
        round: 0,
        parent_seq: null,
        session_id: "s2",
        input_json: null,
        output_json: null,
        answer_json: null,
        status: "waiting",
        started_at: LATEST,
        ended_at: null,
        notify_failed_at: null,
        budget_reached_at: null,
        failure: null,
        start_commit: null,
        merge_json: null,
        workflow_run_id: null,
        workflow_session_id: null,
        attempt: 0,
        exit_code: null,
        signal: null,
        skipped_at: null,
        skipped_to: null,
      },
    ]);
  });

  it("copies a chain on its last step into a run that succeeded, and gives a step the next free id when its suffixed id is another step's skill", async () => {
    await chainOf(
      ["implement", "implement-2", "implement"],
      [
        {
          sessionId: "s0",
          stepIndex: 0,
          nextSessionId: "s1",
          createdAt: AT,
          updatedAt: AT,
        },
        {
          sessionId: "s1",
          stepIndex: 1,
          nextSessionId: "s2",
          createdAt: AT,
          updatedAt: LATER,
        },
        {
          sessionId: "s2",
          stepIndex: 2,
          nextSessionId: null,
          createdAt: LATER,
          updatedAt: LATEST,
        },
      ],
    );
    await db
      .insertInto("session")
      .values([session("s2")])
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(runs()).resolves.toMatchObject([
      { id: "s0", task_id: TASK, status: "success", ended_at: LATEST },
    ]);
    await expect(steps()).resolves.toMatchObject([
      { seq: 0, step_id: "implement", status: "success" },
      { seq: 1, step_id: "implement-2", status: "success" },
      { seq: 2, step_id: "implement-3", status: "success", ended_at: LATEST },
    ]);
  });

  it("leaves out a chain no session holds any more, and drops the old table", async () => {
    await chainOf(
      ["research", "review"],
      [
        {
          sessionId: "gone",
          stepIndex: 0,
          nextSessionId: null,
          createdAt: AT,
          updatedAt: AT,
        },
      ],
    );

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(runs()).resolves.toEqual([]);
    await expect(steps()).resolves.toEqual([]);
    await expect(
      sql`select name from sqlite_master where name = 'flow_run_chain'`.execute(
        db,
      ),
    ).resolves.toMatchObject({ rows: [] });
  });
});

function olderRun(id: string, ref: object | null) {
  return {
    id,
    task_id: TASK,
    flow_name: "ship",
    flow_ref: JSON.stringify({ v: 1, value: ref }),
    flow_snapshot: "{}",
    status: "waiting",
    run_key: id,
    started_at: AT,
    created_at: AT,
    updated_at: LATER,
    version: 7,
  };
}

function stepScriptRun(ending: string | null) {
  return {
    run_id: "run-1",
    seq: 1,
    attempt: 0,
    script: "scripts/check.sh",
    status: ending === null ? "running" : "failed",
    ending,
    exit_code: null,
    signal: null,
    path_seen: null,
    missing_command: null,
    log: "",
    diff: null,
    started_at: AT,
    updated_at: AT,
    ended_at: null,
  };
}

function flowRunRow(id: string) {
  return {
    id,
    task_id: TASK,
    flow_name: "ship",
    flow_level: "project",
    flow_source: null,
    flow_snapshot: "{}",
    status: "running",
    started_at: AT,
    ended_at: null,
    updated_at: AT,
  };
}

function stepRow(runId: string, seq: number) {
  return {
    run_id: runId,
    seq,
    step_id: `step-${String(seq)}`,
    round: 0,
    status: "running",
    started_at: AT,
  };
}

function laneRow(id: string, seq: number, status = "creating") {
  return {
    id,
    task_id: TASK,
    run_id: "run-1",
    parent_seq: 1,
    seq,
    name: "parts-api",
    path: "/work/task.lanes/run-1/parts-api",
    status,
    failure: null,
    created_at: "2026-12-21T09:00:00.000Z",
    updated_at: "2026-12-21T09:00:00.000Z",
  };
}

describe("the flow tables, as the app writes them", () => {
  let db: Kysely<any>;

  beforeEach(async () => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
    await sql`pragma foreign_keys = on`.execute(db);
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db.insertInto("task").values(taskRow(TASK)).execute();
    await db.insertInto("flow_run").values(flowRunRow("run-1")).execute();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("keeps one run per key of a task, and takes a run before its task is saved, as a task made from a flow writes its run first", async () => {
    await db
      .updateTable("flow_run")
      .set({ run_key: "r1" })
      .where("id", "=", "run-1")
      .execute();
    await db
      .insertInto("flow_run")
      .values({ ...flowRunRow("run-2"), run_key: "r2" })
      .execute();
    await db.insertInto("flow_run").values(flowRunRow("run-3")).execute();
    await db.insertInto("flow_run").values(flowRunRow("run-4")).execute();

    await expect(
      db
        .insertInto("flow_run")
        .values({ ...flowRunRow("run-5"), run_key: "r2" })
        .execute(),
    ).rejects.toThrow(/UNIQUE/u);
    await expect(
      db
        .insertInto("flow_run")
        .values({ ...flowRunRow("run-6"), task_id: "not-saved-yet" })
        .execute(),
    ).resolves.toBeDefined();
  });

  it("removes the child runs of a run with it, and keeps a child run only under a run that exists", async () => {
    await db
      .insertInto("flow_run")
      .values({ ...flowRunRow("child"), parent_run_id: "run-1", parent_seq: 3 })
      .execute();
    await db.insertInto("flow_run_step").values(stepRow("child", 0)).execute();

    await expect(
      db
        .insertInto("flow_run")
        .values({ ...flowRunRow("orphan"), parent_run_id: "gone" })
        .execute(),
    ).rejects.toThrow(/FOREIGN KEY/u);
    await db.deleteFrom("flow_run").where("id", "=", "run-1").execute();
    await expect(
      db.selectFrom("flow_run").select("id").execute(),
    ).resolves.toEqual([]);
    await expect(
      db.selectFrom("flow_run_step").selectAll().execute(),
    ).resolves.toEqual([]);
  });

  it("keeps the attempts of a step with it, and only the endings it knows", async () => {
    await db.insertInto("flow_run_step").values(stepRow("run-1", 1)).execute();
    await db
      .insertInto("step_script_run")
      .values([stepScriptRun(null), { ...stepScriptRun("budget"), attempt: 1 }])
      .execute();
    await db
      .insertInto("flow_step_attempt")
      .values({ run_id: "run-1", seq: 1, attempt: 0, started_at: AT })
      .execute();

    await expect(
      db
        .insertInto("step_script_run")
        .values({ ...stepScriptRun("vanished"), attempt: 2 })
        .execute(),
    ).rejects.toThrow("CHECK constraint failed");
    for (const table of ["step_script_run", "flow_step_attempt"]) {
      await expect(
        db
          .insertInto(table)
          .values({
            ...(table === "step_script_run"
              ? stepScriptRun(null)
              : { run_id: "run-1", attempt: 0, started_at: AT }),
            seq: 9,
          })
          .execute(),
      ).rejects.toThrow(/FOREIGN KEY/u);
    }
    await db.deleteFrom("flow_run_step").where("seq", "=", 1).execute();
    for (const table of ["flow_step_attempt", "step_script_run"]) {
      await expect(db.selectFrom(table).selectAll().execute()).resolves.toEqual(
        [],
      );
    }
  });

  it("keeps a variant only under the step that plays it", async () => {
    await db.insertInto("flow_run_step").values(stepRow("run-1", 0)).execute();
    await db
      .insertInto("flow_run_step")
      .values({ ...stepRow("run-1", 1), parent_seq: 0 })
      .execute();

    await expect(
      db
        .insertInto("flow_run_step")
        .values({ ...stepRow("run-1", 5), parent_seq: 4 })
        .execute(),
    ).rejects.toThrow(/FOREIGN KEY/u);
  });

  it("keeps one lane worktree per step run of a run that exists, in a known status, and keeps the run while it has a lane", async () => {
    await db.insertInto("flow_run_step").values(stepRow("run-1", 1)).execute();
    await db.insertInto("lane_worktree").values(laneRow("l1", 2)).execute();

    await expect(
      db.insertInto("lane_worktree").values(laneRow("l2", 2)).execute(),
    ).rejects.toThrow(/UNIQUE/u);
    await expect(
      db
        .insertInto("lane_worktree")
        .values(laneRow("l3", 3, "gone"))
        .execute(),
    ).rejects.toThrow(/CHECK/u);
    await expect(
      db
        .insertInto("lane_worktree")
        .values({ ...laneRow("l4", 4), run_id: "gone" })
        .execute(),
    ).rejects.toThrow(/FOREIGN KEY/u);
    await expect(db.deleteFrom("flow_run").execute()).rejects.toThrow(
      /FOREIGN KEY/u,
    );
  });
});

describe("the SQLite migrations, for the sessions and worktrees of a flow", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("keeps every session as it was, with none of a flow step's columns, and lets two sessions hold one conversation", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0061")).migrateToLatest();
    await db
      .insertInto("session")
      .values({
        ...session("s0"),
        status: "unread",
        conversation_file: "/conversations/s0.jsonl",
        marked_unread: 1,
        pending_prompt: "/review",
        step_instruction: "End with the marker.",
        step_index: 2,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("session")
      .values({
        ...session("s1"),
        conversation_id: "conversation-s0",
        resumed_conversation_id: "conversation-s0",
        step_env_json: '{"v":1}',
        lane_id: "lane-1",
        agent: "codex",
      })
      .execute();

    await expect(
      db.selectFrom("session").selectAll().orderBy("id").execute(),
    ).resolves.toEqual([
      {
        ...session("s0"),
        status: "unread",
        conversation_file: "/conversations/s0.jsonl",
        marked_unread: 1,
        archived_at: null,
        first_started_at: null,
        pending_prompt: "/review",
        step_instruction: "End with the marker.",
        step_index: 2,
        step_env_json: null,
        lane_id: null,
        resumed_conversation_id: null,
        agent: null,
      },
      {
        ...session("s1"),
        conversation_id: "conversation-s0",
        conversation_file: null,
        archived_at: null,
        first_started_at: null,
        pending_prompt: null,
        step_instruction: null,
        step_index: null,
        step_env_json: '{"v":1}',
        lane_id: "lane-1",
        resumed_conversation_id: "conversation-s0",
        agent: "codex",
      },
    ]);
    await expect(
      db
        .insertInto("session")
        .values({ ...session("s2"), state: "paused" })
        .execute(),
    ).rejects.toThrow("CHECK constraint failed");
  });

  it("gives every worktree made before the update the kind of a task's worktree, on its branch", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0061")).migrateToLatest();
    await db
      .insertInto("repo")
      .values({
        id: "repo-1",
        root: "/code/platform",
        name: "platform",
        created_at: AT,
        updated_at: AT,
      })
      .execute();
    await db
      .insertInto("worktree")
      .values({
        task_id: TASK,
        repo_id: "repo-1",
        path: "/work/task",
        branch: "task",
        status: "ready",
        created_at: AT,
        updated_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("worktree")
        .select(["task_id", "kind", "branch", "detached_commit"])
        .execute(),
    ).resolves.toEqual([
      {
        task_id: TASK,
        kind: "worktree",
        branch: "task",
        detached_commit: null,
      },
    ]);
  });
});

describe("the SQLite migrations, for the runs an older app wrote", () => {
  let db: Kysely<any>;

  beforeEach(async () => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
    await new DatabaseMigrator(db, migrationsBefore("0066")).migrateToLatest();
    await db
      .insertInto("flow_run")
      .values([
        olderRun("run-1", { level: "personal", repoPath: null, name: "try" }),
        olderRun("run-2", {
          level: "project",
          repoPath: "/code/platform",
          name: "ship",
        }),
        { ...olderRun("run-3", null), flow_ref: "not json" },
      ])
      .execute();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("reads where the flow of a run comes from in columns of its own", async () => {
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("flow_run")
        .select(["id", "flow_name", "flow_level", "flow_repo_path", "version"])
        .orderBy("id")
        .execute(),
    ).resolves.toEqual([
      {
        id: "run-1",
        flow_name: "try",
        flow_level: "personal",
        flow_repo_path: null,
        version: 7,
      },
      {
        id: "run-2",
        flow_name: "ship",
        flow_level: "project",
        flow_repo_path: "/code/platform",
        version: 7,
      },
      {
        id: "run-3",
        flow_name: "ship",
        flow_level: "project",
        flow_repo_path: null,
        version: 7,
      },
    ]);
  });

  it("keeps the log of every script under the attempt that wrote it, and says a step retried before had an earlier attempt", async () => {
    await db
      .insertInto("flow_run_step")
      .values([
        { ...stepRow("run-1", 0), status: "success" },
        { ...stepRow("run-1", 1), rerun_at: LATER, status: "failed" },
        { ...stepRow("run-1", 2), parent_seq: 1 },
      ])
      .execute();
    await db
      .insertInto("flow_event")
      .values(
        [
          { id: "e1", type: "step-result", status: "failed", at: AT },
          { id: "e2", type: "step-result", status: "success", at: LATEST },
        ].map(({ status, at, ...event }) => ({
          ...event,
          run_id: "run-1",
          seq: 1,
          payload_json: JSON.stringify({ v: 1, value: { status } }),
          created_at: at,
        })),
      )
      .execute();
    await db
      .insertInto("step_script_run")
      .values(
        [0, 1, 7].map((seq) => ({
          id: `run-1/${String(seq)}/0`,
          run_id: "run-1",
          seq,
          round: 0,
          task_id: TASK,
          script: "check.sh",
          status: "failed",
          ending: "code",
          exit_code: seq,
          log: `log of ${String(seq)}`,
          started_at: LATER,
          ended_at: LATEST,
        })),
      )
      .execute();
    await db
      .insertInto("lane_worktree")
      .values({
        id: "lane-1",
        task_id: TASK,
        run_id: "run-1",
        seq: 2,
        name: "api",
        path: "/lanes/api",
        status: "ready",
        created_at: AT,
        updated_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("flow_run_step")
        .select(["seq", "attempt", "parent_seq", "started_at"])
        .orderBy("seq")
        .execute(),
    ).resolves.toEqual([
      { seq: 0, attempt: 0, parent_seq: null, started_at: AT },
      { seq: 1, attempt: 1, parent_seq: null, started_at: LATER },
      { seq: 2, attempt: 0, parent_seq: 1, started_at: AT },
    ]);
    await expect(
      db
        .selectFrom("flow_step_attempt")
        .select(["seq", "attempt", "status", "started_at", "ended_at"])
        .execute(),
    ).resolves.toEqual([
      { seq: 1, attempt: 0, status: "failed", started_at: AT, ended_at: AT },
    ]);
    await expect(
      db
        .selectFrom("step_script_run")
        .select(["seq", "attempt", "exit_code", "log"])
        .orderBy("seq")
        .execute(),
    ).resolves.toEqual([
      { seq: 0, attempt: 0, exit_code: 0, log: "log of 0" },
      { seq: 1, attempt: 1, exit_code: 1, log: "log of 1" },
    ]);
    await expect(
      db.selectFrom("lane_worktree").select(["seq", "parent_seq"]).execute(),
    ).resolves.toEqual([{ seq: 2, parent_seq: 1 }]);
  });
});

describe("the SQLite migrations, for the flow conversations", () => {
  const CHANGE = "0193f5a0-7c1e-7a00-8000-0000000000c1";
  const EARLIER = "0193f5a0-7c1e-7a00-8000-0000000000c2";
  const WRITTEN = "0193f5a0-7c1e-7a00-8000-0000000000c3";
  const ORDINARY = "0193f5a0-7c1e-7a00-8000-0000000000c4";
  let db: Kysely<any>;

  const newPrompt = [
    "You are writing a new Verdikt flow, /tidy. The user asked:",
    "",
    "> Tidy the branch",
    "",
    "Write it in ~/.verdikt/flows/tidy.yaml, at /home/ada/.verdikt/flows/tidy.yaml. A script it runs",
    "lives beside it, its path relative to /home/ada/.verdikt.",
  ].join("\n");

  async function keepTask(
    id: string,
    {
      prompt,
      kind,
      more = [],
      task = {},
    }: {
      prompt: string;
      kind: string;
      more?: object[];
      task?: object;
    },
  ): Promise<void> {
    await db
      .insertInto("task")
      .values({
        ...taskRow(id),
        visibility: "organization",
        created_at: AT,
        updated_at: AT,
        ...task,
      })
      .execute();
    await db
      .insertInto("worktree")
      .values({
        task_id: id,
        repo_id: "repo-1",
        path: `/code/platform#${id}`,
        branch: "main",
        status: "ready",
        kind,
        created_at: AT,
        updated_at: AT,
      })
      .execute();
    await db
      .insertInto("session")
      .values([
        { ...session(`first-${id}`), task_id: id, prompt },
        ...more.map((each) => ({ ...each, task_id: id })),
      ])
      .execute();
  }

  beforeEach(async () => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
    await new DatabaseMigrator(db, migrationsBefore("0066")).migrateToLatest();
    await db
      .insertInto("repo")
      .values({
        id: "repo-1",
        root: "/code/platform",
        name: "platform",
        created_at: AT,
        updated_at: AT,
      })
      .execute();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("makes one of every task a published version made to change or write a flow, even those whose flow kept a later one", async () => {
    await keepTask(CHANGE, {
      prompt: changePrompt("Add a judge\n\nthat scores"),
      kind: "checkout",
    });
    await keepTask(EARLIER, {
      prompt: changePrompt("Add a review"),
      kind: "checkout",
    });
    await keepTask(WRITTEN, { prompt: newPrompt, kind: "checkout" });
    await keepTask(ORDINARY, {
      prompt: changePrompt("Pasted by hand"),
      kind: "worktree",
    });
    await db
      .insertInto("flow_change")
      .values({
        flow_id: "project:/code/platform:change",
        task_id: CHANGE,
        session_id: `first-${CHANGE}`,
        before: "steps: []",
        created_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    const change = {
      flow_id: "project:/code/platform:change",
      flow_name: "change",
      level: "project",
      path: ".verdikt/flows/change.yaml",
      purpose: "change",
      kind: "flow",
      repo_id: null,
      written_at: AT,
      created_at: AT,
    };
    await expect(
      db
        .selectFrom("flow_conversation")
        .selectAll()
        .orderBy("task_id")
        .execute(),
    ).resolves.toEqual([
      {
        ...change,
        task_id: CHANGE,
        session_id: `first-${CHANGE}`,
        request: "Add a judge\n\nthat scores",
        before: "steps: []",
      },
      {
        ...change,
        task_id: EARLIER,
        session_id: `first-${EARLIER}`,
        request: "Add a review",
        before: null,
      },
      {
        task_id: WRITTEN,
        session_id: `first-${WRITTEN}`,
        flow_id: "personal::tidy",
        flow_name: "tidy",
        level: "personal",
        path: "~/.verdikt/flows/tidy.yaml",
        request: "Tidy the branch",
        purpose: "new",
        kind: "flow",
        repo_id: null,
        before: null,
        written_at: AT,
        created_at: AT,
      },
    ]);
  });

  async function conversations(): Promise<unknown[]> {
    return db
      .selectFrom("flow_conversation")
      .innerJoin("task", "task.id", "flow_conversation.task_id")
      .innerJoin("session", "session.id", "flow_conversation.session_id")
      .innerJoin("worktree", "worktree.task_id", "task.id")
      .whereRef("session.task_id", "=", "task.id")
      .select([
        "task.id",
        "task.org_id",
        "task.owner",
        "task.title",
        "task.state",
        "task.archived_at",
        "session.id as session_id",
        "session.state as session_state",
        "session.archived_at as session_archived_at",
        "worktree.path",
        "worktree.kind",
        "flow_conversation.flow_id",
        "flow_conversation.request",
        "flow_conversation.purpose",
        "flow_conversation.before",
      ])
      .orderBy("flow_conversation.created_at", "desc")
      .execute();
  }

  const kept = {
    org_id: NORTHWIND,
    owner: taskRow(CHANGE).owner,
    state: "off",
    archived_at: null,
    session_state: "off",
    session_archived_at: null,
    kind: "checkout",
    flow_id: "project:/code/platform:change",
    purpose: "change",
    before: "steps: []",
  };

  const firstKept = {
    ...kept,
    id: CHANGE,
    title: "Add a button",
    session_id: `first-${CHANGE}`,
    path: `/code/platform#${CHANGE}`,
    request: "Add a judge",
  };

  function splitOf(id: string) {
    return {
      ...kept,
      id,
      title: id,
      session_id: id,
      path: `/code/platform#${id}`,
      request: id,
    };
  }

  async function keepChange(before: string): Promise<void> {
    await db
      .insertInto("flow_change")
      .values({
        flow_id: "project:/code/platform:change",
        task_id: CHANGE,
        session_id: `first-${CHANGE}`,
        before,
        created_at: AT,
      })
      .execute();
  }

  it("makes a conversation of each session of a task that had two, the most recent first", async () => {
    await keepTask(CHANGE, {
      prompt: changePrompt("Add a judge"),
      kind: "checkout",
      task: { state: "off" },
      more: [laterSession("second")],
    });
    await keepChange("steps: []");

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(conversations()).resolves.toEqual([
      splitOf("second"),
      firstKept,
    ]);
  });

  it("keeps each session of a task that had three as it was: on, off or archived, with its upload", async () => {
    await keepTask(CHANGE, {
      prompt: changePrompt("Add a judge"),
      kind: "checkout",
      task: { state: "on" },
      more: [
        laterSession("second", { archived_at: LATER }),
        laterSession("third", {
          state: "on",
          created_at: "2026-11-16T10:00:00.000Z",
          title: "Say goodbye",
          prompt: "",
        }),
      ],
    });
    await keepChange("steps: []");
    await db
      .insertInto("task_panel")
      .values({
        task_id: CHANGE,
        panel: "{}",
        last_session_id: "third",
        saved_at: 1,
        created_at: AT,
        updated_at: AT,
      })
      .execute();
    await db
      .insertInto("conversation_upload")
      .values({
        id: "upload-1",
        org_id: NORTHWIND,
        owner: taskRow(CHANGE).owner,
        conversation_id: "conversation-third",
        session_id: "third",
        task_id: CHANGE,
        file: "/conversations/third.jsonl",
        copy_id: "copy-1",
        offset: 0,
        next_seq: 0,
        tail_start: 0,
        state: "sending",
        created_at: AT,
        updated_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(conversations()).resolves.toEqual([
      {
        ...splitOf("third"),
        state: "on",
        session_state: "on",
        title: "Say goodbye",
        request: "Say goodbye",
      },
      { ...splitOf("second"), state: "archived", archived_at: LATER },
      { ...firstKept, state: "on" },
    ]);
    await expect(
      db.selectFrom("conversation_upload").select("task_id").execute(),
    ).resolves.toEqual([{ task_id: "third" }]);
    await expect(
      db.selectFrom("task_panel").select("last_session_id").execute(),
    ).resolves.toEqual([{ last_session_id: `first-${CHANGE}` }]);
  });

  const RUN_TABLES = [
    "flow_run",
    "flow_run_step",
    "flow_step_attempt",
    "step_script_run",
    "lane_worktree",
  ];

  function runSession(id: string, over: object = {}) {
    return laterSession(id, { task_id: CHANGE, step_index: 0, ...over });
  }

  async function keepRun(
    run: object,
    steps: readonly { id: string; step?: object; session?: object }[],
  ): Promise<void> {
    await db
      .insertInto("flow_run")
      .values({
        ...olderRun("run-1", {
          level: "project",
          repoPath: "/code/platform",
          name: "ship",
        }),
        run_key: Reflect.get(run, "id") ?? "run-1",
        task_id: CHANGE,
        ...run,
      })
      .execute();
    const runId = String(Reflect.get(run, "id") ?? "run-1");
    for (const [seq, { id, step, session: over }] of steps.entries()) {
      await db
        .insertInto("session")
        .values(runSession(id, { step_index: seq, ...over }))
        .execute();
      await db
        .insertInto("flow_run_step")
        .values({ ...stepRow(runId, seq), session_id: id, ...step })
        .execute();
    }
  }

  const RUNS: Record<string, () => Promise<void>> = {
    "waiting for an answer": () =>
      keepRun({ status: "suspended" }, [
        { id: "asks", step: { status: "suspended" } },
      ]),
    "running when the app closed": () =>
      keepRun({ status: "running" }, [
        { id: "plays", session: { state: "on", status: "working" } },
      ]),
    "of a script alone, with no session": async () => {
      await keepRun({ status: "running" }, []);
      await db
        .insertInto("flow_run_step")
        .values(stepRow("run-1", 1))
        .execute();
      await db
        .insertInto("step_script_run")
        .values({
          id: "run-1/1/0",
          run_id: "run-1",
          seq: 1,
          round: 0,
          task_id: CHANGE,
          script: "scripts/check.sh",
          status: "running",
          log: "",
          started_at: AT,
        })
        .execute();
    },
    "that is over, one of its sessions archived": () =>
      keepRun({ status: "success", ended_at: LATER }, [
        { id: "plan", step: { status: "success" } },
        {
          id: "build",
          step: { status: "success" },
          session: { archived_at: LATER },
        },
      ]),
    "with a step played again, its first session off the run": async () => {
      await keepRun({ status: "failed" }, [
        { id: "again", step: { status: "failed" } },
      ]);
      await db.insertInto("session").values(runSession("before")).execute();
    },
    "with variants, each in its lane": async () => {
      await keepRun({ status: "waiting" }, [
        { id: "plan", step: { status: "success" } },
        {
          id: "variant-a",
          step: { parent_seq: 0 },
          session: { lane_id: "lane-a" },
        },
        {
          id: "variant-b",
          step: { parent_seq: 0 },
          session: { lane_id: "lane-b" },
        },
      ]);
      await db
        .insertInto("lane_worktree")
        .values({
          id: "lane-a",
          task_id: CHANGE,
          run_id: "run-1",
          seq: 1,
          name: "api",
          path: "/lanes/api",
          status: "ready",
          created_at: AT,
          updated_at: AT,
        })
        .execute();
    },
    "with a sub-flow": async () => {
      await keepRun({ status: "running" }, [{ id: "parent-step" }]);
      await keepRun({ id: "child", parent_run_id: "run-1", parent_seq: 0 }, [
        { id: "child-step" },
      ]);
    },
  };

  async function rebuildRuns(): Promise<void> {
    await new DatabaseMigrator(db, migrationsBefore("0067")).migrateToLatest();
  }

  async function runSessions(): Promise<unknown[]> {
    return db
      .selectFrom("session")
      .selectAll()
      .where("step_index", "is not", null)
      .orderBy("id")
      .execute();
  }

  async function runState(): Promise<unknown> {
    const rows: Record<string, unknown> = { sessions: await runSessions() };
    for (const table of [...RUN_TABLES, "comment_thread", "document"]) {
      rows[table] = await db.selectFrom(table).selectAll().execute();
    }
    rows.task = await db
      .selectFrom("task")
      .selectAll()
      .where("id", "=", CHANGE)
      .execute();
    rows.worktree = await db
      .selectFrom("worktree")
      .selectAll()
      .where("task_id", "=", CHANGE)
      .execute();
    return rows;
  }

  async function strayRuns(): Promise<unknown[]> {
    const { rows } = await sql`
      select 'session of another task' as stray, session.id
        from flow_run_step as step
        join flow_run as run on run.id = step.run_id
        join session on session.id = step.session_id
       where session.task_id <> run.task_id
      union all
      select 'run in a conversation', run.id
        from flow_run as run
        join flow_conversation as talk on talk.task_id = run.task_id
      union all
      select 'step played by a conversation', step.step_id
        from flow_run_step as step
        join flow_conversation as talk on talk.session_id = step.session_id
      union all
      select 'child run of another task', child.id
        from flow_run as child
        join flow_run as parent on parent.id = child.parent_run_id
       where child.task_id <> parent.task_id
      union all
      select 'lane of another task', lane.id
        from lane_worktree as lane
        join flow_run as run on run.id = lane.run_id
       where lane.task_id <> run.task_id
      union all
      select 'session without a task', session.id
        from session
       where not exists (select 1 from task where task.id = session.task_id)`.execute(
      db,
    );
    return rows;
  }

  async function keepAboutTask(): Promise<void> {
    const synced = {
      org_id: NORTHWIND,
      owner: taskRow(CHANGE).owner,
      visibility: "organization",
      created_at: AT,
      updated_at: AT,
      task_id: CHANGE,
    };
    await db
      .insertInto("comment_thread")
      .values({ ...synced, id: "thread-1", path: "a.md", anchor_json: "{}" })
      .execute();
    await db
      .insertInto("document")
      .values({
        ...synced,
        id: "document-1",
        path: "a.md",
        content_hash: "hash",
        size: 1,
      })
      .execute();
  }

  it.each(Object.keys(RUNS))(
    "leaves a run %s in its task as it was, and gives each conversation beside it a task of its own",
    async (name) => {
      await keepTask(CHANGE, {
        prompt: changePrompt("Add a judge"),
        kind: "checkout",
        task: { state: "on" },
        more: [laterSession("second", { archived_at: LATER })],
      });
      await keepChange("steps: []");
      await keepAboutTask();
      await RUNS[name]?.();
      await rebuildRuns();
      const before = await runState();

      await new DatabaseMigrator(
        db,
        migrationsBefore("0072"),
      ).migrateToLatest();

      await expect(runState()).resolves.toEqual(before);
      await expect(strayRuns()).resolves.toEqual([]);
      await expect(conversations()).resolves.toEqual([
        { ...splitOf("second"), state: "archived", archived_at: LATER },
        {
          ...splitOf(`first-${CHANGE}`),
          state: "on",
          request: "Add a judge",
        },
      ]);
    },
  );

  it.each(Object.keys(RUNS))(
    "leaves a run %s in its archived task, and archives the conversation beside it",
    async (name) => {
      await keepTask(CHANGE, {
        prompt: changePrompt("Add a judge"),
        kind: "checkout",
        task: { state: "archived", archived_at: LATER },
      });
      await keepChange("steps: []");
      await RUNS[name]?.();
      await rebuildRuns();
      const before = await runState();

      await new DatabaseMigrator(
        db,
        migrationsBefore("0072"),
      ).migrateToLatest();

      await expect(runState()).resolves.toEqual(before);
      await expect(strayRuns()).resolves.toEqual([]);
      await expect(conversations()).resolves.toEqual([
        {
          ...splitOf(`first-${CHANGE}`),
          state: "archived",
          archived_at: LATER,
          request: "Add a judge",
        },
      ]);
    },
  );

  it.each(Object.keys(RUNS))(
    "makes no conversation of a task that holds only a run %s",
    async (name) => {
      await keepTask(CHANGE, {
        prompt: changePrompt("Add a judge"),
        kind: "checkout",
      });
      await db.deleteFrom("session").execute();
      await RUNS[name]?.();
      await rebuildRuns();
      const before = await runState();

      await new DatabaseMigrator(
        db,
        migrationsBefore("0072"),
      ).migrateToLatest();

      await expect(runState()).resolves.toEqual(before);
      await expect(conversations()).resolves.toEqual([]);
      await expect(
        db.selectFrom("task").select("id").execute(),
      ).resolves.toEqual([{ id: CHANGE }]);
    },
  );

  it.each([
    { last: "asks", kept: "asks" },
    { last: "second", kept: null },
  ])(
    "opens the task of a run on $kept once its last session was $last",
    async ({ last, kept: expected }) => {
      await keepTask(CHANGE, {
        prompt: changePrompt("Add a judge"),
        kind: "checkout",
        more: [laterSession("second")],
      });
      await RUNS["waiting for an answer"]?.();
      await db
        .insertInto("task_panel")
        .values({
          task_id: CHANGE,
          panel: "{}",
          last_session_id: last,
          saved_at: 1,
          created_at: AT,
          updated_at: AT,
        })
        .execute();

      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      await expect(
        db.selectFrom("task_panel").select("last_session_id").execute(),
      ).resolves.toEqual([{ last_session_id: expected }]);
    },
  );

  it("keeps the last screen of each session with the conversation it becomes", async () => {
    await keepTask(CHANGE, {
      prompt: changePrompt("Add a judge"),
      kind: "checkout",
      more: [laterSession("second")],
    });
    await db
      .insertInto("session_screen")
      .values(
        [`first-${CHANGE}`, "second"].map((id) => ({
          session_id: id,
          task_id: CHANGE,
          screen: `screen of ${id}`,
          created_at: AT,
          updated_at: AT,
        })),
      )
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("session_screen")
        .select(["session_id", "task_id", "screen"])
        .orderBy("session_id")
        .execute(),
    ).resolves.toEqual([
      {
        session_id: `first-${CHANGE}`,
        task_id: CHANGE,
        screen: `screen of first-${CHANGE}`,
      },
      { session_id: "second", task_id: "second", screen: "screen of second" },
    ]);
  });

  it("archives the conversation of a first session that was archived, and leaves the other open", async () => {
    await keepTask(CHANGE, {
      prompt: changePrompt("Add a judge"),
      kind: "checkout",
      task: { state: "off" },
      more: [laterSession("second")],
    });
    await keepChange("steps: []");
    await db
      .updateTable("session")
      .set({ archived_at: LATER })
      .where("id", "=", `first-${CHANGE}`)
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(conversations()).resolves.toEqual([
      splitOf("second"),
      { ...firstKept, state: "archived", archived_at: LATER },
    ]);
  });

  it("keeps every session of an archived task among the archived conversations", async () => {
    await keepTask(CHANGE, {
      prompt: changePrompt("Add a judge"),
      kind: "checkout",
      task: { state: "archived", archived_at: LATER },
      more: [laterSession("second", { archived_at: AT })],
    });
    await keepChange("steps: []");

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    const archived = { state: "archived", archived_at: LATER };
    await expect(conversations()).resolves.toEqual([
      { ...splitOf("second"), ...archived },
      { ...firstKept, ...archived },
    ]);
  });

  it("keeps the file the flow was changed in when it is a .yml one", async () => {
    await keepTask(CHANGE, {
      prompt: changePrompt("Add a judge", ".verdikt/flows/change.yml"),
      kind: "checkout",
    });

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db.selectFrom("flow_conversation").select(["flow_id", "path"]).execute(),
    ).resolves.toEqual([
      {
        flow_id: "project:/code/platform:change",
        path: ".verdikt/flows/change.yml",
      },
    ]);
  });

  it("keeps the flows still new, and every worktree with its repo", async () => {
    await keepTask(WRITTEN, { prompt: newPrompt, kind: "checkout" });
    await db
      .insertInto("new_flow")
      .values({
        flow_id: "personal::tidy",
        name: "tidy",
        path: "~/.verdikt/flows/tidy.yaml",
        request: "Tidy the branch",
        task_id: WRITTEN,
        session_id: `first-${WRITTEN}`,
        created_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db.selectFrom("new_flow").selectAll().execute(),
    ).resolves.toEqual([
      {
        flow_id: "personal::tidy",
        name: "tidy",
        path: "~/.verdikt/flows/tidy.yaml",
        created_at: AT,
      },
    ]);
    await expect(
      db
        .selectFrom("worktree")
        .select(["task_id", "repo_id", "path", "kind"])
        .execute(),
    ).resolves.toEqual([
      {
        task_id: WRITTEN,
        repo_id: "repo-1",
        path: `/code/platform#${WRITTEN}`,
        kind: "checkout",
      },
    ]);
  });

  it("reads a conversation kept before tools had theirs as one on a flow, of no repo of its own", async () => {
    await keepTask(CHANGE, {
      prompt: changePrompt("Add a judge"),
      kind: "checkout",
    });
    await new DatabaseMigrator(
      db,
      migrationsBefore("0088-add-flow-conversation-kind"),
    ).migrateToLatest();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("flow_conversation")
        .select(["flow_id", "request", "kind", "repo_id"])
        .execute(),
    ).resolves.toEqual([
      {
        flow_id: "project:/code/platform:change",
        request: "Add a judge",
        kind: "flow",
        repo_id: null,
      },
    ]);
  });
});

describe("the SQLite migrations, for the events notified", () => {
  let db: Kysely<any>;

  beforeEach(async () => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
    await new DatabaseMigrator(
      db,
      migrationsBefore("0101-name-notified-events"),
    ).migrateToLatest();
  });

  afterEach(async () => {
    await db.destroy();
  });

  async function keptAfter(
    before: Readonly<Record<string, string>>,
  ): Promise<{ name: string; value: unknown }[]> {
    await db
      .insertInto("preference")
      .values(
        Object.entries(before).map(([name, value]) => ({
          name,
          value,
          created_at: AT,
          updated_at: AT,
        })),
      )
      .execute();
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    const rows: { name: string; value: string }[] = await db
      .selectFrom("preference")
      .select(["name", "value"])
      .orderBy("name")
      .execute();
    return rows.map(({ name, value }) => ({ name, value: JSON.parse(value) }));
  }

  it("keeps off each event of a switch that was turned off", async () => {
    await expect(
      keptAfter({
        notificationSound: JSON.stringify({ v: 1, value: true }),
        notifyComments: JSON.stringify({ v: 1, value: true }),
        notifyFlows: JSON.stringify({ v: 1, value: false }),
        notifyReplyFinished: JSON.stringify({ v: 1, value: false }),
      }),
    ).resolves.toEqual([
      {
        name: "deviceNotifications",
        value: {
          v: 1,
          value: {
            "flow-stuck": false,
            "flow-failed": false,
            "flow-interrupted": false,
            "flow-finished": false,
            "reply-finished": false,
          },
        },
      },
      { name: "notificationSound", value: { v: 1, value: true } },
    ]);
  });

  it("keeps nothing of switches left on, or of a value it cannot read", async () => {
    await expect(
      keptAfter({
        notifyNeedsYou: JSON.stringify({ v: 1, value: true }),
        notifyStorage: "{not json",
      }),
    ).resolves.toEqual([]);
  });
});

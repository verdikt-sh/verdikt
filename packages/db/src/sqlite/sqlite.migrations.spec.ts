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
        flow_ref: expect.stringContaining('"name":"ship"'),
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
        parent_run_id: null,
        parent_seq: null,
        created_at: AT,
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
        rerun_at: null,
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
        rerun_at: null,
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
        rerun_at: null,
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

function stepScriptRun(ending: string | null) {
  return {
    id: "run-1/1/0",
    run_id: "run-1",
    seq: 1,
    round: 0,
    task_id: "task-1",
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
    ended_at: null,
  };
}

describe("the SQLite migrations, for the script a flow step runs", () => {
  let db: Kysely<any>;

  beforeEach(async () => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
    await sql`pragma foreign_keys = on`.execute(db);
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("flow_run")
      .values({
        id: "run-1",
        task_id: "task-1",
        flow_name: "ship",
        flow_ref: "{}",
        flow_source: null,
        flow_snapshot: "{}",
        status: "running",
        started_at: AT,
        ended_at: null,
        created_at: AT,
        updated_at: AT,
      })
      .execute();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("keeps the run of a step's script with the run, and only the endings it knows", async () => {
    await db
      .insertInto("step_script_run")
      .values(stepScriptRun(null))
      .execute();
    await db
      .insertInto("step_script_run")
      .values({ ...stepScriptRun("worktree-failed"), id: "run-1/1/2" })
      .execute();

    await expect(
      db
        .insertInto("step_script_run")
        .values({ ...stepScriptRun("vanished"), id: "run-1/1/1" })
        .execute(),
    ).rejects.toThrow("CHECK constraint failed");
    await db.deleteFrom("flow_run").execute();
    await expect(
      db.selectFrom("step_script_run").selectAll().execute(),
    ).resolves.toEqual([]);
  });
});

describe("the SQLite migrations, for a step that reuses the conversation before it", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("keeps every session as it was, with no resumed conversation, and lets two sessions hold one conversation", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0066")).migrateToLatest();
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
        pending_prompt: null,
        step_instruction: null,
        step_index: null,
        step_env_json: null,
        lane_id: null,
        resumed_conversation_id: "conversation-s0",
        agent: null,
      },
    ]);
    await expect(
      db
        .insertInto("session")
        .values({ ...session("s2"), state: "paused" })
        .execute(),
    ).rejects.toThrow("CHECK constraint failed");
  });
});

describe("the SQLite migrations, for a variant that reaches its budget", () => {
  let db: Kysely<any>;

  const RUN = {
    id: "run-1",
    task_id: "task-1",
    flow_name: "try-ab",
    flow_ref: "{}",
    flow_source: null,
    flow_snapshot: "{}",
    status: "running",
    started_at: AT,
    ended_at: null,
    created_at: AT,
    updated_at: AT,
  };

  const STEP = {
    run_id: "run-1",
    seq: 1,
    step_id: "try",
    round: 0,
    parent_seq: 0,
    session_id: null,
    input_json: null,
    output_json: null,
    status: "running",
    started_at: AT,
    ended_at: null,
  };

  function event(id: string, type: string) {
    return {
      id,
      run_id: "run-1",
      seq: 1,
      type,
      payload_json: "{}",
      created_at: AT,
    };
  }

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("keeps every step, with no failure and no start snapshot, and records why a variant failed and the commit its variants start from", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0084")).migrateToLatest();
    await db.insertInto("flow_run").values(RUN).execute();
    await db.insertInto("flow_run_step").values(STEP).execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("flow_run_step")
      .values({
        ...STEP,
        seq: 2,
        failure: "Git could not snapshot the worktree.",
        start_commit: "abc123",
      })
      .execute();

    await expect(
      db
        .selectFrom("flow_run_step")
        .select(["seq", "failure", "start_commit"])
        .orderBy("seq")
        .execute(),
    ).resolves.toEqual([
      { seq: 1, failure: null, start_commit: null },
      {
        seq: 2,
        failure: "Git could not snapshot the worktree.",
        start_commit: "abc123",
      },
    ]);
  });

  it("keeps every step with no merge report, and records the report of a merge step", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0087")).migrateToLatest();
    await db.insertInto("flow_run").values(RUN).execute();
    await db.insertInto("flow_run_step").values(STEP).execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("flow_run_step")
      .values({ ...STEP, seq: 2, merge_json: '{"v":1}' })
      .execute();

    await expect(
      db
        .selectFrom("flow_run_step")
        .select(["seq", "merge_json"])
        .orderBy("seq")
        .execute(),
    ).resolves.toEqual([
      { seq: 1, merge_json: null },
      { seq: 2, merge_json: '{"v":1}' },
    ]);
  });

  it("keeps every step, event and script run, and records when a step reached its budget", async () => {
    await sql`pragma foreign_keys = on`.execute(db);
    await new DatabaseMigrator(db, migrationsBefore("0077")).migrateToLatest();
    await db.insertInto("flow_run").values(RUN).execute();
    await db.insertInto("flow_run_step").values(STEP).execute();
    await db
      .insertInto("flow_event")
      .values(event("e1", "step-start"))
      .execute();
    await db
      .insertInto("step_script_run")
      .values(stepScriptRun("timeout"))
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("flow_event")
      .values(event("e2", "budget-reached"))
      .execute();
    await db
      .insertInto("step_script_run")
      .values({ ...stepScriptRun("budget"), id: "run-1/1/1" })
      .execute();

    await expect(
      db
        .selectFrom("flow_run_step")
        .select(["seq", "budget_reached_at"])
        .execute(),
    ).resolves.toEqual([{ seq: 1, budget_reached_at: null }]);
    await expect(
      db
        .selectFrom("flow_event")
        .select(["id", "type"])
        .orderBy("id")
        .execute(),
    ).resolves.toEqual([
      { id: "e1", type: "step-start" },
      { id: "e2", type: "budget-reached" },
    ]);
    await expect(
      db
        .selectFrom("step_script_run")
        .select(["id", "ending"])
        .orderBy("id")
        .execute(),
    ).resolves.toEqual([
      { id: "run-1/1/0", ending: "timeout" },
      { id: "run-1/1/1", ending: "budget" },
    ]);
    await expect(
      db.insertInto("flow_event").values(event("e3", "spent")).execute(),
    ).rejects.toThrow("CHECK constraint failed");
    await db.deleteFrom("flow_run").execute();
    await expect(
      db.selectFrom("flow_event").selectAll().execute(),
    ).resolves.toEqual([]);
    await expect(
      db.selectFrom("step_script_run").selectAll().execute(),
    ).resolves.toEqual([]);
  });
});

function laneRow(id: string, seq: number, status = "creating") {
  return {
    id,
    task_id: "task-1",
    run_id: "run-1",
    seq,
    name: "parts-api",
    path: "/work/task.lanes/run-1/parts-api",
    status,
    failure: null,
    created_at: "2026-12-21T09:00:00.000Z",
    updated_at: "2026-12-21T09:00:00.000Z",
  };
}

describe("the lane worktrees table (ADR-0226)", () => {
  let db: Kysely<any>;

  beforeEach(async () => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("keeps one lane worktree per step run of a run, in a known status", async () => {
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
      db.selectFrom("lane_worktree").select(["id", "seq", "status"]).execute(),
    ).resolves.toEqual([{ id: "l1", seq: 2, status: "creating" }]);
  });
});

describe("the SQLite migrations, for a session in a lane's worktree (ADR-0226)", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("keeps every session in the task's worktree, and lets a session name its lane", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0086")).migrateToLatest();
    await db.insertInto("session").values(session("s0")).execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("session")
      .values({ ...session("s1"), lane_id: "lane-1" })
      .execute();

    await expect(
      db
        .selectFrom("session")
        .select(["id", "lane_id"])
        .orderBy("id")
        .execute(),
    ).resolves.toEqual([
      { id: "s0", lane_id: null },
      { id: "s1", lane_id: "lane-1" },
    ]);
  });
});

describe("the SQLite migrations, for the agent a session runs", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("leaves the agent of an earlier session unset, and keeps the agent of a new one", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0088")).migrateToLatest();
    await db.insertInto("session").values(session("s0")).execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("session")
      .values({ ...session("s1"), agent: "codex" })
      .execute();

    await expect(
      db.selectFrom("session").select(["id", "agent"]).orderBy("id").execute(),
    ).resolves.toEqual([
      { id: "s0", agent: null },
      { id: "s1", agent: "codex" },
    ]);
  });
});

function flowRunRow(id: string) {
  return {
    id,
    task_id: TASK,
    flow_name: "ship",
    flow_ref: "{}",
    flow_source: null,
    flow_snapshot: "{}",
    status: "running",
    started_at: AT,
    ended_at: null,
    created_at: AT,
    updated_at: AT,
  };
}

describe("the SQLite migrations, for the run a flow step starts", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("leaves an earlier run without a parent, and keeps the run and step of a child run", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0089")).migrateToLatest();
    await db.insertInto("flow_run").values(flowRunRow("run-0")).execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("flow_run")
      .values({ ...flowRunRow("run-1"), parent_run_id: "run-0", parent_seq: 3 })
      .execute();

    await expect(
      db
        .selectFrom("flow_run")
        .select(["id", "parent_run_id", "parent_seq"])
        .orderBy("id")
        .execute(),
    ).resolves.toEqual([
      { id: "run-0", parent_run_id: null, parent_seq: null },
      { id: "run-1", parent_run_id: "run-0", parent_seq: 3 },
    ]);
  });
});

function stepRow(seq: number) {
  return {
    run_id: "run-0",
    seq,
    step_id: `step-${String(seq)}`,
    round: 0,
    status: "running",
    started_at: AT,
  };
}

describe("the SQLite migrations, for the workflow a step runs", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("leaves an earlier step run without a workflow run, and keeps the workflow run of a new one", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0090")).migrateToLatest();
    await db.insertInto("flow_run").values(flowRunRow("run-0")).execute();
    await db.insertInto("flow_run_step").values(stepRow(0)).execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    await db
      .insertInto("flow_run_step")
      .values({ ...stepRow(1), workflow_run_id: "wf_501f17c4-c4d" })
      .execute();

    await expect(
      db
        .selectFrom("flow_run_step")
        .select(["seq", "workflow_run_id"])
        .orderBy("seq")
        .execute(),
    ).resolves.toEqual([
      { seq: 0, workflow_run_id: null },
      { seq: 1, workflow_run_id: "wf_501f17c4-c4d" },
    ]);
  });
});

import { randomUUIDv7 } from "node:crypto";

import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import {
  SYNC_PULL_MAX_CHANGES,
  SYNCED_TABLE_NAMES,
  type SyncedChange,
  type SyncedTableName,
} from "@repo/server-contract/sync.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { SyncRepository } from "./sync.repository";
import type { ChangePage, ChangeWindow } from "./sync.repository.port";
import type { SyncTables } from "./sync.tables";

const ORGANIZATION = "org-1";
const OTHER_ORGANIZATION = "org-2";
const MEMBERS = ["member-1", "member-2", "member-3"] as const;
const STRANGER = "member-without-a-row";
const VIEWERS = [...MEMBERS, STRANGER];
const AT = new Date("2026-12-01T10:00:00.000Z");
const PARENT_TASK = "task-1";
const PARENT_THREAD = "thread-1";
const UNCUT = Number.MAX_SAFE_INTEGER;

let container: StartedPostgreSqlContainer;
let db: Kysely<SyncTables>;
let repository: SyncRepository;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<SyncTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
  repository = new SyncRepository(db);
});

beforeEach(async () => {
  for (const table of [
    "member_task_label",
    ...SYNCED_TABLE_NAMES.toReversed(),
    "sync_counter",
  ] as const) {
    await sql`delete from ${sql.table(table)}`.execute(db);
  }
  const elsewhere = { organizationId: OTHER_ORGANIZATION, seq: 0 };
  await place({ ...elsewhere, table: "task", id: PARENT_TASK });
  await place({ ...elsewhere, table: "comment_thread", id: PARENT_THREAD });
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

interface Placed {
  id?: string;
  table: SyncedTableName;
  seq: number;
  owner?: string;
  visibility?: string;
  organizationId?: string;
  isDeleted?: boolean;
  text?: string;
}

async function place({
  id = randomUUIDv7(),
  table,
  seq,
  owner = MEMBERS[0],
  visibility = "organization",
  organizationId = ORGANIZATION,
  isDeleted = false,
  text = "a few words",
}: Placed): Promise<string> {
  const row = {
    id,
    org_id: organizationId,
    owner,
    visibility,
    created_at: AT,
    updated_at: AT,
    deleted_at: isDeleted ? AT : null,
    sync_seq: String(seq),
  };
  switch (table) {
    case "task":
      await db
        .insertInto("task")
        .values({
          ...row,
          title: "Fix the login",
          repo_name: "verdikt",
          branch: null,
          position: 1,
          archived_at: null,
          archived_documents: null,
        })
        .execute();
      await db
        .insertInto("member_task_label")
        .values({
          task_id: id,
          key: "client",
          org_id: organizationId,
          value: text,
          origin_kind: "member",
          origin_name: null,
          set_by: owner,
          set_at: AT,
        })
        .execute();
      break;
    case "comment_thread":
      await db
        .insertInto("comment_thread")
        .values({
          ...row,
          task_id: PARENT_TASK,
          path: "plan.md",
          anchor_json: JSON.stringify({
            v: 1,
            value: { unit: "block", exact: text, prefix: null, suffix: null },
          }),
          resolved_at: null,
          resolved_by: null,
        })
        .execute();
      break;
    case "comment":
      await db
        .insertInto("comment")
        .values({
          ...row,
          thread_id: PARENT_THREAD,
          body: text,
          edited_at: null,
          written_with: null,
        })
        .execute();
      break;
    case "document":
      await db
        .insertInto("document")
        .values({
          ...row,
          task_id: PARENT_TASK,
          path: "plan.md",
          content_hash: "a".repeat(64),
          size: 12,
        })
        .execute();
      break;
    case "task_activity":
      await place({
        table: "task",
        id,
        seq: 0,
        organizationId: OTHER_ORGANIZATION,
      });
      await db
        .insertInto("task_activity")
        .values({
          ...row,
          flow_name: null,
          personal: false,
          run_status: null,
          step_name: null,
          step_round: 0,
          step_index: 0,
          step_count: 0,
          sessions: 1,
          working: 1,
          needs_input: 0,
          failed: 0,
        })
        .execute();
      break;
    case "automation_copy":
      await db
        .insertInto("automation_copy")
        .values({
          ...row,
          visibility: "private",
          name: "Nightly",
          flow_level: "project",
          flow_name: "rpi",
          repo_name: "verdikt",
          repo_remote: null,
          launch_text: text,
          inputs: JSON.stringify({ v: 1, value: { values: {}, secrets: [] } }),
          agent: null,
          cron: "0 3 * * *",
          enabled: true,
          device_id: "device-1",
          take_overs: 0,
        })
        .execute();
      break;
    case "label_name":
      await db
        .insertInto("label_name")
        .values({
          ...row,
          key: "client",
          value: null,
          to_key: null,
          to_value: null,
          hidden_before: null,
        })
        .execute();
      break;
    default:
      throw new TypeError("No row for an unknown table", {
        cause: table satisfies never,
      });
  }
  return id;
}

async function reach(seq: number): Promise<void> {
  await sql`
    insert into sync_counter (org_id, sync_seq) values (${ORGANIZATION}, ${seq})
    on conflict (org_id) do update set sync_seq = excluded.sync_seq`.execute(
    db,
  );
}

function pull(window: Partial<ChangeWindow>): Promise<ChangePage> {
  return repository.changesAfter({
    memberId: MEMBERS[0],
    organizationId: ORGANIZATION,
    after: 0,
    limit: SYNC_PULL_MAX_CHANGES,
    largestBytes: UNCUT,
    ...window,
  });
}

async function drain(
  window: Partial<ChangeWindow>,
  between: () => Promise<void> = () => Promise.resolve(),
): Promise<ChangePage[]> {
  const pages: ChangePage[] = [];
  let after = window.after ?? 0;
  for (;;) {
    const page = await pull({ ...window, after });
    pages.push(page);
    if (!page.more) {
      return pages;
    }
    expect(page.cursor).toBeGreaterThan(after);
    expect(page.cursor).toBe(page.changes.at(-1)?.seq);
    after = page.cursor;
    await between();
  }
}

function changesOf(pages: readonly ChangePage[]): SyncedChange[] {
  return pages.flatMap(({ changes }) => changes);
}

async function visibleTo(
  memberId: string,
): Promise<{ seq: number; table: string; id: string }[]> {
  const found = [];
  for (const table of SYNCED_TABLE_NAMES) {
    const { rows } = await sql<{
      id: string;
      owner: string;
      visibility: string;
      seq: string;
    }>`
      select id, owner, visibility, sync_seq as seq from ${sql.table(table)}
      where org_id = ${ORGANIZATION}`.execute(db);
    for (const { id, owner, visibility, seq } of rows) {
      const isShared =
        visibility === "organization" && table !== "automation_copy";
      if (owner === memberId || isShared) {
        found.push({ seq: Number(seq), table, id });
      }
    }
  }
  return found.toSorted((a, b) => a.seq - b.seq);
}

function namesOf(changes: readonly SyncedChange[]) {
  return changes.map(({ seq, table, row }) => ({ seq, table, id: row.id }));
}

const LARGE = "x".repeat(1000);

describe("SyncRepository.changesAfter", () => {
  it("cuts a page once its texts pass the largest size, and goes on from there", async () => {
    for (const [index, table] of (
      [
        "comment",
        "comment_thread",
        "automation_copy",
        "task",
        "comment",
      ] as const
    ).entries()) {
      await place({ table, seq: index + 1, text: LARGE });
    }
    await reach(5);

    const pages = await drain({ largestBytes: 2500 });

    expect(
      pages.map(({ changes, cursor, more, reached }) => ({
        seqs: changes.map(({ seq }) => seq),
        cursor,
        more,
        reached,
      })),
    ).toEqual([
      { seqs: [1, 2], cursor: 2, more: true, reached: 5 },
      { seqs: [3, 4], cursor: 4, more: true, reached: 5 },
      { seqs: [5], cursor: 5, more: false, reached: 5 },
    ]);
  });

  it("counts all that each label of a task sends, not only its words", async () => {
    for (let seq = 1; seq <= 10; seq += 1) {
      const taskId = await place({ table: "task", seq });
      await db
        .insertInto("member_task_label")
        .values(
          Array.from({ length: 20 }, (_, index) => ({
            task_id: taskId,
            key: `k${index}`,
            org_id: ORGANIZATION,
            value: null,
            origin_kind: "tool",
            origin_name: "the name of a tool",
            set_by: MEMBERS[0],
            set_at: AT,
          })),
        )
        .execute();
    }
    await reach(10);
    const largestBytes = 10_000;

    const pages = await drain({ largestBytes });

    expect(changesOf(pages)).toHaveLength(10);
    for (const { changes } of pages) {
      const labels = changes.map(({ row }) => row.labels);
      expect(JSON.stringify(labels).length).toBeLessThanOrEqual(largestBytes);
    }
  });

  it("counts what starts an automation in the size of a page", async () => {
    for (const seq of [1, 2]) await place({ table: "automation_copy", seq });
    await db
      .updateTable("automation_copy")
      .set({
        trigger: JSON.stringify({ v: 1, value: { kind: "tool", LARGE } }),
      })
      .execute();
    await reach(2);

    const pages = await drain({ largestBytes: 100 });

    expect(pages.map(({ changes }) => changes.length)).toEqual([1, 1]);
  });

  it("gives a row larger than a page alone, rather than none", async () => {
    await place({ table: "comment", seq: 1 });
    await place({ table: "comment_thread", seq: 2, text: LARGE });
    await place({ table: "comment", seq: 3 });
    await reach(3);

    const pages = await drain({ largestBytes: 100 });

    expect(pages.map(({ changes }) => changes.map(({ seq }) => seq))).toEqual([
      [1],
      [2],
      [3],
    ]);
  });

  it("moves the cursor to the end for a member who may see none of the changes, however large", async () => {
    for (let seq = 1; seq <= 5; seq += 1) {
      await place({
        table: "comment_thread",
        seq,
        visibility: "private",
        text: LARGE,
      });
      await place({ table: "automation_copy", seq: seq + 5, text: LARGE });
    }
    await reach(10);

    await expect(
      pull({ memberId: STRANGER, limit: 2, largestBytes: 1 }),
    ).resolves.toMatchObject({ changes: [], cursor: 10, more: false });
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "gives by cut pages what it gives uncut, to every viewer, seed %i",
    async (seed) => {
      const random = seeded(seed);
      const pick = <Item>(items: readonly Item[]): Item =>
        items[Math.floor(random() * items.length)]!;
      let seq = 0;
      for (let index = 0; index < 250; index += 1) {
        seq += random() < 0.2 ? 1 + Math.floor(random() * 4) : 1;
        await place({
          table: pick(SYNCED_TABLE_NAMES),
          seq,
          owner: pick(MEMBERS),
          visibility: random() < 0.4 ? "private" : "organization",
          organizationId: random() < 0.1 ? OTHER_ORGANIZATION : ORGANIZATION,
          isDeleted: random() < 0.2,
          text: "é\n".repeat(1 + Math.floor(random() ** 4 * 20_000)),
        });
      }
      const reached = seq + Math.floor(random() * 3);
      await reach(reached);

      const readings = VIEWERS.map((memberId) => ({
        memberId,
        windows: [1, 5_000, 60_000, 400_000].map((largestBytes) => ({
          largestBytes,
          limit: pick([1, 7, 50, SYNC_PULL_MAX_CHANGES]),
          after: pick([0, 0, Math.floor(random() * reached)]),
        })),
      }));
      await Promise.all(
        readings.map(async ({ memberId, windows }) => {
          const expected = await visibleTo(memberId);
          const uncut = await pull({ memberId });
          expect(uncut).toMatchObject({ cursor: reached, more: false });
          expect(namesOf(uncut.changes)).toEqual(expected);

          for (const window of windows) {
            const pages = await drain({ memberId, ...window });

            expect(changesOf(pages)).toEqual(
              uncut.changes.filter((change) => change.seq > window.after),
            );
            expect(pages.at(-1)?.cursor).toBe(reached);
            for (const { changes } of pages) {
              expect(changes.length).toBeLessThanOrEqual(window.limit);
            }
          }
        }),
      );
    },
  );

  it.each([1, 2, 3])(
    "brings a device to the last state of every row while rows change between its pages, seed %i",
    async (seed) => {
      const random = seeded(seed);
      let seq = 0;
      const ids: string[] = [];
      for (let index = 0; index < 60; index += 1) {
        seq += 1;
        ids.push(await place({ table: "comment", seq, text: LARGE }));
      }
      await reach(seq);
      let writes = 40;
      async function write(): Promise<void> {
        if (writes === 0) {
          return;
        }
        writes -= 1;
        seq += 1;
        await db
          .updateTable("comment")
          .set({ sync_seq: String(seq), body: `${seq}${LARGE}` })
          .where("id", "=", ids[Math.floor(random() * ids.length)]!)
          .execute();
        await reach(seq);
      }

      const pages = await drain({ largestBytes: 3_500 }, write);

      const device = new Map(
        changesOf(pages).map((change) => [change.row.id, change.seq]),
      );
      expect(device).toEqual(
        new Map((await visibleTo(MEMBERS[0])).map((row) => [row.id, row.seq])),
      );
    },
  );
});

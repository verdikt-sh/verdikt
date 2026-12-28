import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import type { DynamicModule } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { DATABASE_DIALECT } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import Database from "better-sqlite3";
import { vi } from "vitest";

const QUIET_MS = 1000;
const POLL_MS = 50;
const SETTLES_MS = 30_000;
const AT = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

export interface StartOptions {
  module: DynamicModule;
  filename: string;
}

export interface StartedOn {
  ready: Map<string, number>;
  settled: Map<string, number>;
}

export interface SeedStartInput {
  tasks: number;
  leftOn?: boolean;
}

function shapeOf(text: string): string {
  return text
    .replaceAll(/\((?:\?|null)(?:, (?:\?|null))*\)/gu, "(?)")
    .replaceAll(/\(\?\)(?:, \(\?\))+/gu, "(?)");
}

function countsOf(texts: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const text of texts) {
    const shape = shapeOf(text);
    counts.set(shape, (counts.get(shape) ?? 0) + 1);
  }
  return counts;
}

export async function startOn({
  module,
  filename,
}: StartOptions): Promise<TestingModule> {
  const app = await Test.createTestingModule({ imports: [module] })
    .overrideProvider(DATABASE_DIALECT)
    .useValue(new SqliteDatabaseDialectAdapter({ filename }))
    .compile();
  return app.init();
}

export async function queriesOfStart(
  options: StartOptions,
): Promise<StartedOn> {
  const prepared = vi.spyOn(Database.prototype, "prepare");
  const texts = (): string[] => prepared.mock.calls.map(([text]) => text);
  try {
    const app = await startOn(options);
    const ready = countsOf(texts());
    await vi.waitFor(
      () => {
        if (taskIdsWithoutActivityIn(options.filename).length > 0) {
          throw new Error("some tasks have no activity yet");
        }
      },
      { timeout: SETTLES_MS, interval: POLL_MS },
    );
    let seen = -1;
    let quietSince = performance.now();
    while (performance.now() - quietSince < QUIET_MS) {
      if (prepared.mock.calls.length !== seen) {
        seen = prepared.mock.calls.length;
        quietSince = performance.now();
      }
      await new Promise((resolve) => {
        setTimeout(resolve, POLL_MS);
      });
    }
    const settled = countsOf(texts());
    await app.close();
    return { ready, settled };
  } finally {
    prepared.mockRestore();
  }
}

function taskIdsWithoutActivityIn(filename: string): string[] {
  const database = new DatabaseSync(filename, { readOnly: true });
  try {
    return database
      .prepare(
        "select id from task where id not in (select id from task_activity)",
      )
      .all()
      .map(({ id }) => String(id));
  } finally {
    database.close();
  }
}

export function seedStart(
  filename: string,
  { tasks, leftOn = false }: SeedStartInput,
): void {
  const database = new Database(filename);
  const orgId = randomUUID();
  const owner = randomUUID();
  const repoId = randomUUID();
  const shared = { org_id: orgId, owner, created_at: AT, updated_at: AT };
  const dated = { created_at: AT, updated_at: AT };
  const insert = (table: string, row: Record<string, unknown>): void => {
    const columns = Object.keys(row);
    database
      .prepare(
        `insert into ${table} (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`,
      )
      .run(...Object.values(row));
  };
  database.exec("begin");
  try {
    database
      .prepare("delete from preference where name = 'localIdentity'")
      .run();
    insert("preference", {
      name: "localIdentity",
      value: JSON.stringify({ v: 1, value: { orgId, owner } }),
      ...dated,
    });
    insert("repo", {
      id: repoId,
      root: "/code/widget",
      name: "widget",
      ...dated,
    });
    for (let index = 0; index < tasks * 2; index += 1) {
      const archived = index >= tasks;
      const taskId = randomUUID();
      const threadId = randomUUID();
      insert("task", {
        id: taskId,
        ...shared,
        title: `Task ${String(index)}`,
        repo_name: "widget",
        branch: `task-${String(index)}`,
        position: index,
        state: archived ? "archived" : leftOn ? "on" : "off",
        archived_at: archived ? AT : null,
      });
      const heard = {
        session_id: randomUUID(),
        conversation_id: randomUUID(),
      };
      insert("session_event", {
        id: randomUUID(),
        ...heard,
        n: 1,
        event: "Stop",
        status: "idle",
        payload_json: "null",
        payload_bytes: 4,
        ...dated,
      });
      insert("session", {
        id: heard.session_id,
        task_id: taskId,
        conversation_id: heard.conversation_id,
        title: "Write the plan",
        prompt: "Write the plan",
        state: "off",
        started: 1,
        model: "default",
        effort: "high",
        permission_mode: "own",
        fast_mode: 0,
        conversation_file: `/conversations/${String(index)}.jsonl`,
        last_active_at: AT,
        ...dated,
      });
      insert("comment_thread", {
        id: threadId,
        ...shared,
        task_id: taskId,
        path: "docs/plan.md",
        anchor_json: "{}",
      });
      insert("comment", {
        id: randomUUID(),
        ...shared,
        thread_id: threadId,
        body: "Why this one?",
      });
      insert("document", {
        id: randomUUID(),
        ...shared,
        task_id: taskId,
        path: `docs/${String(index)}/plan.md`,
        content_hash: "0".repeat(64),
        size: 1,
      });
      insert("task_label", {
        task_id: taskId,
        key: "client",
        org_id: orgId,
        value: "Acme",
        origin_kind: "hand",
        set_by: owner,
        set_at: AT,
      });
      insert("worktree", {
        task_id: taskId,
        repo_id: repoId,
        path: `/code/worktrees/${String(index)}`,
        branch: `task-${String(index)}`,
        status: "ready",
        ...dated,
      });
    }
    database.exec("commit");
  } finally {
    database.close();
  }
}

export function activitiesIn(filename: string): unknown[] {
  const database = new Database(filename, { readonly: true });
  try {
    return database
      .prepare(
        "select sessions, deleted_at is not null as deleted from task_activity",
      )
      .all();
  } finally {
    database.close();
  }
}

export function refuseOneActivity(filename: string): void {
  const database = new Database(filename);
  database.exec(
    "create trigger refuse_one before insert on task_activity when new.id = (select min(id) from task) begin select raise(abort, 'refused'); end",
  );
  database.close();
}

export function keepOneUnreadableActivity(filename: string): string {
  const database = new Database(filename);
  try {
    return String(
      database
        .prepare(
          "insert into task_activity (id, org_id, owner, created_at, updated_at, personal, step_round, step_index, step_count, sessions, working, needs_input, failed) select id, org_id, owner, 'unreadable', 'unreadable', 0, 0, 0, 0, 0, 0, 0, 0 from task order by id limit 1 returning id",
        )
        .pluck()
        .get(),
    );
  } finally {
    database.close();
  }
}

export function recordedTasksIn(filename: string): string[] {
  const database = new Database(filename, { readonly: true });
  try {
    return database
      .prepare("select id from task_activity where sessions = 1")
      .pluck()
      .all()
      .map(String);
  } finally {
    database.close();
  }
}

export function costGapsIn(filename: string): number {
  const database = new Database(filename, { readonly: true });
  try {
    return Number(
      database
        .prepare("select count(*) from cost_gap where reason = 'file-gone'")
        .pluck()
        .get(),
    );
  } finally {
    database.close();
  }
}

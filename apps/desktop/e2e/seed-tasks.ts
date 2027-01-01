import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const LOCAL_IDENTITY = "localIdentity";

export const SEED_DATABASE = "app.db";

export function seedRepo(userData: string, name: string): string {
  return join(userData, "seed-repos", name);
}

type Identity = { orgId: string; owner: string };

export type SeededStatus = "idle" | "unread" | "failed";

type SeedSessionInput = {
  id?: string;
  title: string;
  status?: SeededStatus;
  archivedAt?: Date;
};

export type SeedTaskInput = {
  id?: string;
  title: string;
  repoName?: string;
  pinned?: boolean;
  state?: "on" | "off";
  worktree?: "ready" | "failed";
  worktreePath?: string;
  archivedAt?: Date;
  touchedAt?: Date;
  archivedDocuments?: number;
  sessions?: readonly SeedSessionInput[];
};

function isIdentity(value: unknown): value is Identity {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "orgId") === "string" &&
    typeof Reflect.get(value, "owner") === "string"
  );
}

export function localIdentityOf(database: DatabaseSync, at: string): Identity {
  const row = database
    .prepare("select value from preference where name = ?")
    .get(LOCAL_IDENTITY);
  const stored: unknown =
    typeof row?.value === "string" ? JSON.parse(row.value) : null;
  const value: unknown =
    typeof stored === "object" && stored !== null
      ? Reflect.get(stored, "value")
      : null;
  if (isIdentity(value)) {
    return value;
  }
  const minted = { orgId: randomUUID(), owner: randomUUID() };
  database
    .prepare(
      "insert into preference (name, value, created_at, updated_at) values (?, ?, ?, ?)",
    )
    .run(LOCAL_IDENTITY, JSON.stringify({ v: 1, value: minted }), at, at);
  return minted;
}

function nextPosition(database: DatabaseSync): number {
  const row = database
    .prepare("select coalesce(max(position) + 1, 0) as next from task")
    .get();
  return Number(row?.next ?? 0);
}

function repoIdOf(
  database: DatabaseSync,
  userData: string,
  name: string,
  at: string,
): string {
  const root = seedRepo(userData, name);
  const row = database.prepare("select id from repo where root = ?").get(root);
  if (typeof row?.id === "string") {
    return row.id;
  }
  const id = randomUUID();
  database
    .prepare(
      "insert into repo (id, root, name, created_at, updated_at) values (?, ?, ?, ?, ?)",
    )
    .run(id, root, name, at, at);
  return id;
}

function inTransaction<T>(database: DatabaseSync, write: () => T): T {
  database.exec("begin");
  try {
    const written = write();
    database.exec("commit");
    return written;
  } catch (error) {
    database.exec("rollback");
    throw error;
  }
}

export function branchOf(taskId: string): string {
  return `seed/${taskId}`;
}

export function seedTasks(
  userData: string,
  tasks: readonly SeedTaskInput[],
  writtenIn?: Identity,
): string[] {
  const database = new DatabaseSync(join(userData, SEED_DATABASE));
  try {
    const now = Date.now();
    const at = new Date(now).toISOString();
    const { orgId, owner } = writtenIn ?? localIdentityOf(database, at);
    const insertTask = database.prepare(
      "insert into task (id, org_id, owner, created_at, updated_at, title, repo_name, position, state, pinned, archived_at, archived_documents, branch) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const insertSession = database.prepare(
      "insert into session (id, task_id, conversation_id, title, prompt, state, status, marked_unread, started, model, effort, permission_mode, fast_mode, archived_at, last_active_at, created_at, updated_at) values (?, ?, ?, ?, ?, 'off', ?, 0, 1, 'default', 'high', 'own', 0, ?, ?, ?, ?)",
    );
    const insertWorktree = database.prepare(
      "insert into worktree (task_id, repo_id, path, branch, status, failure, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const writeSessions = (
      taskId: string,
      {
        sessions,
        touchedAt,
      }: { sessions: readonly SeedSessionInput[]; touchedAt: number },
    ): void => {
      for (const [place, session] of sessions.entries()) {
        const createdAt = new Date(touchedAt - place * 1000).toISOString();
        insertSession.run(
          session.id ?? randomUUID(),
          taskId,
          randomUUID(),
          session.title,
          session.title,
          session.status ?? "idle",
          session.archivedAt?.toISOString() ?? null,
          createdAt,
          createdAt,
          createdAt,
        );
      }
    };
    const worktrees = join(userData, "seed-worktrees");
    return inTransaction(database, () => {
      const first = nextPosition(database);
      const repoIds = new Map<string, string>();
      return tasks.map((task, index) => {
        const id = task.id ?? randomUUID();
        const archivedAt = task.archivedAt?.toISOString() ?? null;
        const repoName = task.repoName ?? "platform";
        const touchedAt = task.touchedAt?.getTime() ?? now;
        const touched = new Date(touchedAt).toISOString();
        insertTask.run(
          id,
          orgId,
          owner,
          touched,
          touched,
          task.title,
          repoName,
          first + index,
          archivedAt === null ? (task.state ?? "off") : "archived",
          task.pinned === true ? 1 : 0,
          archivedAt,
          archivedAt === null ? null : (task.archivedDocuments ?? null),
          branchOf(id),
        );
        if (archivedAt === null) {
          const repoId =
            repoIds.get(repoName) ?? repoIdOf(database, userData, repoName, at);
          repoIds.set(repoName, repoId);
          const path = task.worktreePath ?? join(worktrees, id);
          mkdirSync(path, { recursive: true });
          const failed = task.worktree === "failed";
          insertWorktree.run(
            id,
            repoId,
            path,
            branchOf(id),
            failed ? "failed" : "ready",
            failed ? "interrupted" : null,
            at,
            at,
          );
        }
        writeSessions(id, { sessions: task.sessions ?? [], touchedAt });
        return id;
      });
    });
  } finally {
    database.close();
  }
}

export function seedArchivedTasks(
  userData: string,
  {
    count,
    titleOf,
    writtenIn,
  }: {
    count: number;
    titleOf: (index: number) => string;
    writtenIn?: Identity;
  },
): string[] {
  const archivedAt = new Date();
  return seedTasks(
    userData,
    Array.from({ length: count }, (_unused, index) => ({
      title: titleOf(index),
      archivedAt,
    })),
    writtenIn,
  );
}

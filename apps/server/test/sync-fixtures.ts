import { createHash, randomUUIDv7 } from "node:crypto";

import type {
  PushedMutation,
  SyncedTableName,
} from "@repo/server-contract/sync.contract";
import { Client } from "pg";

import type { AccountsFixtures } from "./accounts-fixtures";
import type { ServerClient } from "./server-under-test";

export type UnnumberedMutation = Omit<PushedMutation, "id">;

export interface SyncedRow {
  id: string;
  org_id: string;
  owner: string;
  sync_seq: string;
  updated_at: Date;
}

const CREATED_AT = "2026-11-01T10:00:00.000Z";

function syncedArgs(id: string): Record<string, unknown> {
  return {
    id,
    visibility: "organization",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    deletedAt: null,
  };
}

export function taskSave(
  id: string = randomUUIDv7(),
  overrides: Record<string, unknown> = {},
): UnnumberedMutation {
  return {
    name: "task.save",
    args: {
      ...syncedArgs(id),
      title: "Fix the login",
      repoName: "verdikt",
      repoRemote: null,
      branch: "fix/login",
      position: 1,
      state: "on",
      pinned: false,
      archivedAt: null,
      archivedDocuments: null,
      ...overrides,
    },
  };
}

export function taskActivitySave(
  taskId: string,
  overrides: Record<string, unknown> = {},
): UnnumberedMutation {
  return {
    name: "taskActivity.save",
    args: {
      ...syncedArgs(taskId),
      flowName: "ship",
      personal: false,
      runStatus: "running",
      stepName: "review",
      stepRound: 0,
      stepIndex: 5,
      stepCount: 8,
      sessions: 2,
      working: 1,
      needsInput: 0,
      failed: 0,
      ...overrides,
    },
  };
}

export function automationSave(
  id: string = randomUUIDv7(),
  overrides: Record<string, unknown> = {},
): UnnumberedMutation {
  return {
    name: "automation.save",
    args: {
      id,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
      deletedAt: null,
      name: "Client report",
      flowLevel: "project",
      flowName: "report",
      repoName: "website",
      repoRemote: "github.com/acme/website",
      launchText: null,
      inputs: { client: "acme" },
      secretInputs: ["token"],
      cron: "0 8 * * *",
      enabled: true,
      deviceId: "device-1",
      takeOvers: 0,
      ...overrides,
    },
  };
}

export interface LabelChangeOptions {
  set?: Record<string, string | null>;
  remove?: string[];
  origin?: { kind: string; name: string | null };
}

export function taskLabel(
  taskId: string,
  {
    set = {},
    remove = [],
    origin = { kind: "hand", name: null },
  }: LabelChangeOptions,
): UnnumberedMutation {
  return {
    name: "task.label",
    args: {
      id: taskId,
      updatedAt: CREATED_AT,
      set: Object.entries(set).map(([key, value]) => ({
        key,
        value,
        originKind: origin.kind,
        originName: origin.name,
        setAt: CREATED_AT,
      })),
      remove,
    },
  };
}

export function labelNameSave(
  id: string,
  overrides: Record<string, unknown> = {},
): UnnumberedMutation {
  return {
    name: "labelName.save",
    args: {
      ...syncedArgs(id),
      key: "client",
      value: "acme",
      toKey: null,
      toValue: "Acme Corp",
      hiddenBefore: null,
      ...overrides,
    },
  };
}

export function commentThreadSave(
  id: string,
  taskId: string,
): UnnumberedMutation {
  return {
    name: "commentThread.save",
    args: {
      ...syncedArgs(id),
      taskId,
      path: "docs/plan.md",
      anchor: { unit: "block", exact: "The plan", prefix: null, suffix: null },
      resolvedAt: null,
      resolvedBy: null,
    },
  };
}

export function commentThreadResolve(
  id: string,
  resolvedAt: string | null,
): UnnumberedMutation {
  return {
    name: "commentThread.resolve",
    args: {
      id,
      resolvedAt,
      updatedAt: resolvedAt ?? "2026-11-04T10:00:00.000Z",
    },
  };
}

export function commentSave(id: string, threadId: string): UnnumberedMutation {
  return {
    name: "comment.save",
    args: {
      ...syncedArgs(id),
      threadId,
      body: "Looks good",
      editedAt: null,
    },
  };
}

export interface SavedDocument {
  id: string;
  taskId: string;
  content: string | Uint8Array;
}

export interface DocumentColumns {
  path: string;
  deletedAt: string | null;
  visibility: "private" | "organization";
}

const DOCUMENT_COLUMNS: DocumentColumns = {
  path: ".verdikt/tasks/fix-login/plan.md",
  deletedAt: null,
  visibility: "organization",
};

export function dated(
  mutation: UnnumberedMutation,
  updatedAt: string,
): UnnumberedMutation {
  return { ...mutation, args: { ...mutation.args, updatedAt } };
}

export async function uploadDocument(
  client: ServerClient,
  content: string,
): Promise<void> {
  await client.documents.upload({
    query: { hash: contentHashOf(content) },
    body: new File([content], "document", {
      type: "application/octet-stream",
    }),
  });
}

export async function setKeep(
  client: ServerClient,
  { kind, keep }: { kind: "documents" | "comments"; keep: boolean },
): Promise<void> {
  const { kinds } = await client.storage.read({ period: "30d" });
  const revision = kinds.find((stored) => stored.kind === kind)?.policy
    .revision;
  await client.storage.setPolicy({
    kind,
    keep,
    maxAgeDays: null,
    maxBytes: null,
    confirmed: true,
    revision: revision ?? 0,
  });
}

export function contentHashOf(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

export function documentSave(
  { id, taskId, content }: SavedDocument,
  columns: Partial<DocumentColumns> = {},
): UnnumberedMutation {
  const { path, deletedAt, visibility } = { ...DOCUMENT_COLUMNS, ...columns };
  return {
    name: "document.save",
    args: {
      ...syncedArgs(id),
      visibility,
      deletedAt,
      taskId,
      path,
      contentHash: contentHashOf(content),
      size: Buffer.byteLength(content),
    },
  };
}

export function numbered(
  mutations: UnnumberedMutation[],
  firstId = 1,
): PushedMutation[] {
  return mutations.map((mutation, index) => ({
    id: firstId + index,
    ...mutation,
  }));
}

const LOCK_POLL_MS = 20;

const LOCK_WAIT_MS = 10_000;

export class HeldLock {
  #open = true;

  public constructor(private readonly client: Client) {}

  public async waitForWaiters(count: number, statement = "%"): Promise<void> {
    const deadline = Date.now() + LOCK_WAIT_MS;
    while (Date.now() < deadline) {
      await this.client.query("select pg_stat_clear_snapshot()");
      const { rows } = await this.client.query(
        "select pid from pg_stat_activity where pid <> pg_backend_pid() and wait_event_type = 'Lock' and query like $1",
        [statement],
      );
      if (rows.length >= count) {
        return;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, LOCK_POLL_MS);
      });
    }
    throw new Error(`fewer than ${count} queries waited on a lock`);
  }

  public async release(): Promise<void> {
    if (this.#open) {
      this.#open = false;
      await this.client.query("commit");
      await this.client.end();
    }
  }
}

export class SyncFixtures {
  public constructor(
    private readonly accounts: AccountsFixtures,
    private readonly databaseUrl: string,
  ) {}

  public lockCounter(): Promise<HeldLock> {
    return this.hold("select sync_seq from sync_counter for update");
  }

  public lockTable(
    table: "task" | "comment_thread" | "comment" | "member_cost_session",
  ): Promise<HeldLock> {
    return this.hold(`lock table ${table} in access exclusive mode`);
  }

  public rows(table: SyncedTableName, ids: string[]): Promise<SyncedRow[]> {
    return this.accounts.query<SyncedRow>(
      `select id, org_id, owner, sync_seq, updated_at from ${table} where id = any($1) order by sync_seq`,
      [ids],
    );
  }

  public async runStatusOf(taskId: string): Promise<string | null> {
    const [row] = await this.accounts.query<{ run_status: string | null }>(
      "select run_status from task_activity where id = $1",
      [taskId],
    );
    return row?.run_status ?? null;
  }

  public async copyTask(id: string, copies: number): Promise<void> {
    await this.accounts.query(
      `with counter as (
         update sync_counter set sync_seq = sync_seq + $2::bigint
         returning sync_seq - $2::bigint as base
       )
       insert into task
       select (jsonb_populate_record(
         task,
         jsonb_build_object('id', gen_random_uuid(), 'sync_seq', counter.base + copy)
       )).*
       from task, counter, generate_series(1, $2::int) as copy
       where task.id = $1`,
      [id, copies],
    );
  }

  public async livingOf(
    table: "comment_thread" | "comment" | "document",
  ): Promise<string[]> {
    const rows = await this.accounts.query<{ id: string }>(
      `select id from ${table} where deleted_at is null and org_id in (select org_id from sync_counter)`,
      [],
    );
    return rows.map(({ id }) => id);
  }

  public async reached(): Promise<number> {
    const [counter] = await this.accounts.query<{ sync_seq: string }>(
      "select sync_seq from sync_counter",
    );
    return Number(counter?.sync_seq ?? 0);
  }

  private async hold(statement: string): Promise<HeldLock> {
    const client = new Client({ connectionString: this.databaseUrl });
    await client.connect();
    await client.query("begin");
    await client.query(statement);
    return new HeldLock(client);
  }
}

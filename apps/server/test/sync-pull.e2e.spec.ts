import { randomUUIDv7 } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import {
  SYNC_PULL_DEFAULT_CHANGES,
  SYNC_PULL_MAX_CHANGES,
  SYNC_MUTATION_NAMES,
  SYNCED_TABLE_NAMES,
  type Pulled,
  type SyncMutationName,
  type SyncedTableName,
  syncMutationArgs,
} from "@repo/server-contract/sync.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import { type ApplyWaiting, waitingPoliciesOf } from "./storage-fixtures";
import {
  SyncFixtures,
  automationSave,
  type UnnumberedMutation,
  commentSave,
  commentThreadSave,
  contentHashOf,
  documentSave,
  commentThreadResolve,
  numbered,
  setKeep,
  taskActivitySave,
  taskSave,
  uploadDocument,
} from "./sync-fixtures";

async function startServer(): Promise<{
  app: NestExpressApplication;
  baseUrl: string;
}> {
  vi.resetModules();
  const { createApp } = await import("~/app.factory");
  const { StartupService } = await import("~/startup/startup.service");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  await app.get(StartupService).run();
  return { app, baseUrl: await app.getUrl() };
}

function pulledRow(
  mutation: UnnumberedMutation,
  owner: string,
): Record<string, unknown> {
  const labels = mutation.name === "task.save" ? { labels: [] } : {};
  return { ...mutation.args, ...labels, owner };
}

const SAVE_OF: Record<SyncedTableName, SyncMutationName> = {
  task: SYNC_MUTATION_NAMES.TASK_SAVE,
  comment_thread: SYNC_MUTATION_NAMES.COMMENT_THREAD_SAVE,
  comment: SYNC_MUTATION_NAMES.COMMENT_SAVE,
  document: SYNC_MUTATION_NAMES.DOCUMENT_SAVE,
  task_activity: SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE,
  automation_copy: SYNC_MUTATION_NAMES.AUTOMATION_SAVE,
  label_name: SYNC_MUTATION_NAMES.LABEL_NAME_SAVE,
};

function saveOf(table: string): SyncMutationName {
  const known = SYNCED_TABLE_NAMES.find((name) => name === table);
  if (known === undefined) {
    throw new Error(`no save names the table ${table}`);
  }
  return SAVE_OF[known];
}

async function push(
  client: ServerClient,
  mutations: UnnumberedMutation[],
): Promise<void> {
  const pushed = await client.sync.push({
    clientId: randomUUIDv7(),
    mutations: numbered(mutations),
  });
  expect(pushed.results.map((result) => result.status)).toEqual(
    mutations.map(() => "applied"),
  );
}

describe("the changes an app pulls after a number", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let sync: SyncFixtures;
  let ownerId: string;
  let owner: ServerClient;
  let alex: Joined;
  let applyWaiting: ApplyWaiting;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    sync = new SyncFixtures(fixtures, container.getConnectionUri());
    let ownerToken: string;
    ({ sessionToken: ownerToken, memberId: ownerId } =
      await fixtures.signUpOwner(serverClient(baseUrl)));
    applyWaiting = await waitingPoliciesOf(app, fixtures);
    owner = serverClient(baseUrl, ownerToken);
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("gives nothing while the organization has written nothing", async () => {
    await expect(owner.sync.pull({ after: 0 })).resolves.toEqual({
      changes: [],
      cursor: 0,
      reached: 0,
      more: false,
      directory: 0,
      storage: null,
      history: null,
    });
  });

  it("gives every change after a number in the order of its numbers, the three tables mixed, and nothing more from the cursor", async () => {
    const [taskId, otherTaskId, threadId] = [
      randomUUIDv7(),
      randomUUIDv7(),
      randomUUIDv7(),
    ];
    const mutations = [
      taskSave(taskId),
      commentThreadSave(threadId, taskId),
      taskSave(otherTaskId, { visibility: "private" }),
      commentSave(randomUUIDv7(), threadId),
    ];
    const before = await sync.reached();
    await push(owner, mutations);

    const pulled = await owner.sync.pull({ after: before });

    expect(pulled).toEqual({
      changes: [
        {
          seq: before + 1,
          table: "task",
          row: pulledRow(mutations[0]!, ownerId),
        },
        {
          seq: before + 2,
          table: "comment_thread",
          row: pulledRow(mutations[1]!, ownerId),
        },
        {
          seq: before + 3,
          table: "task",
          row: pulledRow(mutations[2]!, ownerId),
        },
        {
          seq: before + 4,
          table: "comment",
          row: pulledRow(mutations[3]!, ownerId),
        },
      ],
      cursor: before + 4,
      reached: before + 4,
      more: false,
      directory: 0,
      storage: null,
      history: null,
    });
    await expect(owner.sync.pull({ after: pulled.cursor })).resolves.toEqual({
      changes: [],
      cursor: before + 4,
      reached: before + 4,
      more: false,
      directory: 0,
      storage: null,
      history: null,
    });
  });

  it("gives each row as the arguments of the save of its table, plus its owner, a deleted row included", async () => {
    const [taskId, threadId] = [randomUUIDv7(), randomUUIDv7()];
    const comment = commentSave(randomUUIDv7(), threadId);
    const before = await sync.reached();
    await push(owner, [
      taskSave(taskId),
      commentThreadSave(threadId, taskId),
      {
        ...comment,
        args: { ...comment.args, deletedAt: "2026-11-02T10:00:00.000Z" },
      },
    ]);

    const { changes } = await owner.sync.pull({ after: before });

    expect(changes.map((change) => change.table)).toEqual([
      "task",
      "comment_thread",
      "comment",
    ]);
    expect(changes.at(-1)?.row.deletedAt).toBe("2026-11-02T10:00:00.000Z");
    for (const { table, row } of changes) {
      const { owner: rowOwner, labels, ...args } = row;
      expect(rowOwner).toBe(ownerId);
      expect(labels).toEqual(table === "task" ? [] : undefined);
      expect(syncMutationArgs[saveOf(table)].parse(args)).toEqual(args);
    }
  });

  it("gives a task the remote of its repository, and none to a task an older app saved without one", async () => {
    const [withRemote, withoutRemote] = [randomUUIDv7(), randomUUIDv7()];
    const before = await sync.reached();
    await push(owner, [
      taskSave(withRemote, { repoRemote: "github.com/verdikt-sh/verdikt" }),
      taskSave(withoutRemote, { repoRemote: undefined }),
    ]);

    const { changes } = await owner.sync.pull({ after: before });

    expect(changes.map((change) => change.row.repoRemote)).toEqual([
      "github.com/verdikt-sh/verdikt",
      null,
    ]);
  });

  it("gives a document as the arguments of its save, with its path, hash and size", async () => {
    const content = `# Plan ${randomUUIDv7()}\n`;
    await owner.documents.upload({
      query: { hash: contentHashOf(content) },
      body: new File([content], "document", {
        type: "application/octet-stream",
      }),
    });
    const [taskId, documentId] = [randomUUIDv7(), randomUUIDv7()];
    const saved = documentSave({ id: documentId, taskId, content });
    const before = await sync.reached();
    await push(owner, [taskSave(taskId), saved]);

    const { changes } = await alex.client.sync.pull({ after: before });

    const document = changes.find(({ table }) => table === "document");
    const { owner: rowOwner, ...args } = document?.row ?? {};
    expect(rowOwner).toBe(ownerId);
    expect(syncMutationArgs[SAVE_OF.document].parse(args)).toEqual(saved.args);
  });

  it("holds the documents of other kinds back from an app that names no kinds, as one of before the document kinds, and moves its cursor past them", async () => {
    const shot = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
    const plan = `# Plan ${randomUUIDv7()}\n`;
    await owner.documents.upload({
      query: { hash: contentHashOf(shot), kind: "image" },
      body: new File([shot], "document", { type: "application/octet-stream" }),
    });
    await owner.documents.upload({
      query: { hash: contentHashOf(plan) },
      body: new File([plan], "document", { type: "application/octet-stream" }),
    });
    const taskId = randomUUIDv7();
    const image = documentSave(
      { id: randomUUIDv7(), taskId, content: shot },
      { path: ".verdikt/tasks/fix-login/shot.png" },
    );
    const markdown = documentSave({
      id: randomUUIDv7(),
      taskId,
      content: plan,
    });
    const before = await sync.reached();
    await push(owner, [taskSave(taskId), image, markdown]);

    const old = await alex.client.sync.pull({ after: before });
    const upgraded = await alex.client.sync.pull({
      after: before,
      kinds: ["markdown", "html", "image", "pdf", "other-file"],
    });

    expect(old.changes.map(({ seq }) => seq)).toEqual([before + 1, before + 3]);
    expect(old.cursor).toBe(before + 3);
    expect(upgraded.changes.map(({ seq }) => seq)).toEqual([
      before + 1,
      before + 2,
      before + 3,
    ]);
  });

  it("holds a document back from an app that does not name its kind, even on a full page, and still moves the cursor past it", async () => {
    const shot = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x00, 0xfe]);
    await owner.documents.upload({
      query: { hash: contentHashOf(shot), kind: "image" },
      body: new File([shot], "document", { type: "application/octet-stream" }),
    });
    const taskId = randomUUIDv7();
    const before = await sync.reached();
    await push(owner, [
      taskSave(taskId),
      documentSave(
        { id: randomUUIDv7(), taskId, content: shot },
        { path: ".verdikt/tasks/fix-login/shot.gif" },
      ),
      taskSave(),
    ]);

    const page = await alex.client.sync.pull({
      after: before,
      limit: 2,
      kinds: ["markdown", "html", "pdf"],
    });

    expect(page.changes.map(({ seq }) => seq)).toEqual([before + 1]);
    expect(page).toMatchObject({ cursor: before + 2, more: true });
  });

  it("gives a row changed then deleted once, in its last state", async () => {
    const taskId = randomUUIDv7();
    const deleted = taskSave(taskId, {
      title: "Renamed",
      deletedAt: "2026-11-02T10:00:00.000Z",
    });
    const before = await sync.reached();
    await push(owner, [
      taskSave(taskId),
      taskSave(taskId, { title: "Renamed" }),
      deleted,
    ]);

    await expect(owner.sync.pull({ after: before })).resolves.toEqual({
      changes: [
        { seq: before + 3, table: "task", row: pulledRow(deleted, ownerId) },
      ],
      cursor: before + 3,
      reached: before + 3,
      more: false,
      directory: 0,
      storage: null,
      history: null,
    });
  });

  it("gives the changes by pages, with no change twice and none missed", async () => {
    const tasks = Array.from({ length: 5 }, () => taskSave());
    const before = await sync.reached();
    await push(owner, tasks);

    const pages: Pulled[] = [];
    let after = before;
    let more = true;
    while (more) {
      const page = await owner.sync.pull({ after, limit: 2 });
      pages.push(page);
      ({ cursor: after, more } = page);
    }

    expect(
      pages.map((page) => ({
        seqs: page.changes.map((change) => change.seq),
        cursor: page.cursor,
        more: page.more,
      })),
    ).toEqual([
      { seqs: [before + 1, before + 2], cursor: before + 2, more: true },
      { seqs: [before + 3, before + 4], cursor: before + 4, more: true },
      { seqs: [before + 5], cursor: before + 5, more: false },
    ]);
    expect(pages.flatMap((page) => page.changes.map((c) => c.row))).toEqual(
      tasks.map((task) => pulledRow(task, ownerId)),
    );
  });

  it("hides the private row of another member, moves the cursor past it, and gives the rows they share with their owner", async () => {
    const privateTask = taskSave(randomUUIDv7(), { visibility: "private" });
    const sharedTask = taskSave();
    const before = await sync.reached();
    await push(alex.client, [privateTask, sharedTask]);

    await expect(owner.sync.pull({ after: before })).resolves.toEqual({
      changes: [
        {
          seq: before + 2,
          table: "task",
          row: pulledRow(sharedTask, alex.memberId),
        },
      ],
      cursor: before + 2,
      reached: before + 2,
      more: false,
      directory: 0,
      storage: null,
      history: null,
    });
    await expect(
      alex.client.sync.pull({ after: before }),
    ).resolves.toMatchObject({
      changes: [{ seq: before + 1 }, { seq: before + 2 }],
    });
  });

  it("gives the other members the activity of a shared task as the arguments of its save, its last state only, and hides the one of a private task", async () => {
    const [sharedTask, privateTask] = [randomUUIDv7(), randomUUIDv7()];
    const before = await sync.reached();
    await push(alex.client, [
      taskSave(sharedTask),
      taskSave(privateTask, { visibility: "private" }),
      taskActivitySave(sharedTask),
      taskActivitySave(privateTask, { visibility: "private" }),
      taskActivitySave(sharedTask, { stepIndex: 6, working: 0 }),
    ]);

    const { changes } = await owner.sync.pull({ after: before });

    const activities = changes.filter(
      (change) => change.table === "task_activity",
    );
    expect(activities).toEqual([
      {
        seq: before + 5,
        table: "task_activity",
        row: pulledRow(
          taskActivitySave(sharedTask, { stepIndex: 6, working: 0 }),
          alex.memberId,
        ),
      },
    ]);
  });

  it("gives an automation back to its owner alone, whoever asks, whatever its save claims", async () => {
    const [mine, theirs] = [randomUUIDv7(), randomUUIDv7()];
    const before = await sync.reached();
    await push(owner, [automationSave(mine, { visibility: "organization" })]);
    await push(alex.client, [
      automationSave(theirs, { visibility: "organization" }),
    ]);

    const pulledBy = async (client: ServerClient) =>
      (await client.sync.pull({ after: before })).changes;

    await expect(pulledBy(owner)).resolves.toEqual([
      {
        seq: before + 1,
        table: "automation_copy",
        row: {
          ...pulledRow(automationSave(mine), ownerId),
          visibility: "private",
        },
      },
    ]);
    await expect(pulledBy(alex.client)).resolves.toEqual([
      {
        seq: before + 2,
        table: "automation_copy",
        row: {
          ...pulledRow(automationSave(theirs), alex.memberId),
          visibility: "private",
        },
      },
    ]);
  });

  it("keeps the agent of an automation when an older app saves it without one", async () => {
    const id = randomUUIDv7();
    const agent = {
      id: "codex",
      model: "gpt-5",
      effort: "high",
      permissionMode: "ask",
      fastMode: false,
    };
    const pushed = async (overrides: Record<string, unknown>) => {
      const before = await sync.reached();
      await push(owner, [automationSave(id, overrides)]);
      const { changes } = await owner.sync.pull({ after: before });
      return changes[0]?.row;
    };

    expect(await pushed({})).not.toHaveProperty("agent");
    expect(await pushed({ agent })).toMatchObject({ agent });
    expect(await pushed({ name: "Weekly report" })).toMatchObject({
      name: "Weekly report",
      agent,
    });
  });

  it("gives its owner back the thread another member resolved, with that member as the resolver", async () => {
    const taskId = randomUUIDv7();
    const threadId = randomUUIDv7();
    await push(alex.client, [
      taskSave(taskId),
      commentThreadSave(threadId, taskId),
    ]);
    const before = await sync.reached();
    await push(owner, [
      commentThreadResolve(threadId, "2026-11-03T10:00:00.000Z"),
    ]);

    await expect(
      alex.client.sync.pull({ after: before }),
    ).resolves.toMatchObject({
      changes: [
        {
          seq: before + 1,
          table: "comment_thread",
          row: {
            id: threadId,
            owner: alex.memberId,
            resolvedAt: "2026-11-03T10:00:00.000Z",
            resolvedBy: ownerId,
            updatedAt: "2026-11-03T10:00:00.000Z",
          },
        },
      ],
    });
  });

  it("moves the cursor to what is reached when a page is not full of rows the member may see", async () => {
    const before = await sync.reached();
    await push(alex.client, [
      taskSave(randomUUIDv7(), { visibility: "private" }),
      taskSave(randomUUIDv7(), { visibility: "private" }),
      taskSave(randomUUIDv7(), { visibility: "private" }),
    ]);

    await expect(owner.sync.pull({ after: before, limit: 2 })).resolves.toEqual(
      {
        changes: [],
        cursor: before + 3,
        reached: before + 3,
        more: false,
        directory: 0,
        storage: null,
        history: null,
      },
    );
  });

  it("gives an empty page at what is reached for a number beyond it", async () => {
    const reached = await sync.reached();

    await expect(owner.sync.pull({ after: reached + 100 })).resolves.toEqual({
      changes: [],
      cursor: reached,
      reached,
      more: false,
      directory: 0,
      storage: null,
      history: null,
    });
  });

  it(`gives ${SYNC_PULL_DEFAULT_CHANGES} changes when the app does not say how many`, async () => {
    const before = await sync.reached();
    const taskId = randomUUIDv7();
    await push(owner, [taskSave(taskId)]);
    await sync.copyTask(taskId, SYNC_PULL_DEFAULT_CHANGES);

    const pulled = await owner.sync.pull({ after: before });

    expect(pulled.changes).toHaveLength(SYNC_PULL_DEFAULT_CHANGES);
    expect(pulled).toMatchObject({
      cursor: before + SYNC_PULL_DEFAULT_CHANGES,
      more: true,
    });
  });

  it.each([0, SYNC_PULL_MAX_CHANGES + 1])(
    "refuses a page of %i changes",
    async (limit) => {
      await expect(owner.sync.pull({ after: 0, limit })).rejects.toMatchObject({
        status: 400,
      });
    },
  );

  it("gives back the AI that wrote a comment, cut and cleaned, and keeps it for the same words only", async () => {
    const [taskId, threadId] = [randomUUIDv7(), randomUUIDv7()];
    const comment = commentSave(randomUUIDv7(), threadId);
    const before = await sync.reached();
    const pushed = async (
      change: Record<string, unknown>,
    ): Promise<Record<string, unknown> | undefined> => {
      await push(owner, [{ ...comment, args: { ...comment.args, ...change } }]);
      const { changes } = await owner.sync.pull({ after: before });
      return changes.find(({ table }) => table === "comment")?.row;
    };
    await push(owner, [taskSave(taskId), commentThreadSave(threadId, taskId)]);

    expect(await pushed({})).not.toHaveProperty("writtenWith");
    expect(
      await pushed({ writtenWith: `Cla\u001Bude${"x".repeat(100)}` }),
    ).toMatchObject({ writtenWith: `Claude${"x".repeat(34)}` });
    expect(await pushed({ writtenWith: "Claude" })).toMatchObject({
      writtenWith: "Claude",
    });
    expect(await pushed({ editedAt: null })).toMatchObject({
      writtenWith: "Claude",
    });
    expect(await pushed({ body: "Rewritten" })).not.toHaveProperty(
      "writtenWith",
    );
  });

  it("never gives a number beyond what was reached when the page began, while a push commits", async () => {
    const taskId = randomUUIDv7();
    const threadId = randomUUIDv7();
    await push(owner, [taskSave(taskId), commentThreadSave(threadId, taskId)]);
    const before = await sync.reached();
    const comment = commentSave(randomUUIDv7(), threadId);
    const tasks = await sync.lockTable("task");
    try {
      const pulling = owner.sync.pull({ after: before });
      await tasks.waitForWaiters(1, '%select % from "task"%');
      await push(owner, [comment]);
      await tasks.release();
      const pulled = await pulling;

      expect(pulled).toEqual({
        changes: [],
        cursor: before,
        reached: before,
        more: false,
        directory: 0,
        storage: null,
        history: null,
      });
      await expect(owner.sync.pull({ after: pulled.cursor })).resolves.toEqual({
        changes: [
          {
            seq: before + 1,
            table: "comment",
            row: pulledRow(comment, ownerId),
          },
        ],
        cursor: before + 1,
        reached: before + 1,
        more: false,
        directory: 0,
        storage: null,
        history: null,
      });
    } finally {
      await tasks.release();
    }
  });

  it("gives a device every row a policy deleted, page after page, to the author and to the other member", async () => {
    const taskId = randomUUIDv7();
    const content = `# Plan ${randomUUIDv7()}\n`;
    await uploadDocument(owner, content);
    const ids = Array.from({ length: 5 }, () => randomUUIDv7());
    await push(owner, [
      taskSave(taskId),
      ...ids.map((id) => documentSave({ id, taskId, content })),
    ]);
    const before = await sync.reached();

    await setKeep(owner, { kind: "documents", keep: false });
    await applyWaiting();
    await vi.waitFor(async () => {
      await expect(sync.livingOf("document")).resolves.toEqual([]);
    });
    await setKeep(owner, { kind: "documents", keep: true });

    for (const client of [owner.sync, alex.client.sync]) {
      const gone: string[] = [];
      let page: Pulled = await client.pull({ after: before, limit: 2 });
      for (;;) {
        for (const { table, row } of page.changes) {
          expect(table).toBe("document");
          expect(row).toMatchObject({ deletedAt: expect.any(String) });
          gone.push(String(row.id));
        }
        if (!page.more) {
          break;
        }
        page = await client.pull({ after: page.cursor, limit: 2 });
      }
      expect(gone).toEqual(expect.arrayContaining(ids));
      expect(new Set(gone).size).toBe(gone.length);
    }
  });

  it("refuses a pull without a session", async () => {
    await expect(
      serverClient(baseUrl).sync.pull({ after: 0 }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });
});

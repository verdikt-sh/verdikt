import { randomUUIDv7 } from "node:crypto";
import { connect } from "node:net";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { REQUEST_BODY_LIMIT_BYTES } from "@repo/server-contract/access";
import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { SERVER_API_PREFIX } from "@repo/server-contract/index";
import { SYNC_ANCHOR_EXACT_MAX } from "@repo/server-contract/sync.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import {
  SyncFixtures,
  automationSave,
  commentSave,
  commentThreadResolve,
  commentThreadSave,
  contentHashOf,
  dated,
  documentSave,
  numbered,
  setKeep,
  taskActivitySave,
  taskSave,
  type UnnumberedMutation,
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

const MIB = 1024 * 1024;

const BODY_LIMIT = REQUEST_BODY_LIMIT_BYTES;

function statusOfUpload(
  baseUrl: string,
  { token, declared }: { token: string; declared: boolean },
): Promise<number | "closed"> {
  const { hostname, port } = new URL(baseUrl);
  const chunks = BODY_LIMIT / MIB + 1;
  const data = Buffer.alloc(MIB, "x");
  const framed = declared
    ? data
    : Buffer.concat([
        Buffer.from(`${MIB.toString(16)}\r\n`),
        data,
        Buffer.from("\r\n"),
      ]);
  const head = [
    `POST ${SERVER_API_PREFIX}/sync/push HTTP/1.1`,
    `host: ${hostname}:${port}`,
    `authorization: Bearer ${token}`,
    "content-type: application/json",
    declared ? `content-length: ${chunks * MIB}` : "transfer-encoding: chunked",
    "",
    "",
  ].join("\r\n");
  return new Promise((resolve, reject) => {
    let answer = "";
    const socket = connect(Number(port), hostname, () => {
      socket.write(head);
      writeFrom(0);
    });
    const writeFrom = (index: number): void => {
      if (answer !== "" || index === chunks || socket.destroyed) {
        return;
      }
      socket.write(framed, () => {
        writeFrom(index + 1);
      });
    };
    socket.on("data", (received: Buffer) => {
      answer += received.toString("latin1");
      const status = /^HTTP\/1\.1 (\d{3})/u.exec(answer)?.[1];
      if (status !== undefined) {
        resolve(Number(status));
        socket.destroy();
      }
    });
    socket.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE" && error.code !== "ECONNRESET") {
        reject(error);
      }
    });
    socket.on("close", () => {
      resolve("closed");
    });
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

describe("a pushed mutation, written once and numbered", () => {
  let container: StartedPostgreSqlContainer;
  const running: NestExpressApplication[] = [];
  let baseUrl: string;
  let fixtures: AccountsFixtures;
  let sync: SyncFixtures;
  let ownerToken: string;
  let ownerId: string;
  let owner: ServerClient;
  let alex: Joined;
  let organizationId: string;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    const started = await startServer();
    running.push(started.app);
    ({ baseUrl } = started);
    fixtures = new AccountsFixtures(container.getConnectionUri());
    sync = new SyncFixtures(fixtures, container.getConnectionUri());
    ({ sessionToken: ownerToken, memberId: ownerId } =
      await fixtures.signUpOwner(serverClient(baseUrl)));
    owner = serverClient(baseUrl, ownerToken);
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
    const account = await owner.account.me();
    organizationId = account.organization.id ?? "";
  });

  afterAll(async () => {
    for (const started of running) {
      await started.close();
    }
    await container?.stop();
  });

  async function statusesOf(
    mutations: UnnumberedMutation[],
    client = owner,
  ): Promise<unknown[]> {
    const { results } = await client.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered(mutations),
    });
    return results.map(({ status, code }) => code ?? status);
  }

  async function pulledRow(id: string): Promise<Record<string, unknown>> {
    const { changes } = await alex.client.sync.pull({ after: 0, limit: 500 });
    return { ...changes.find(({ row }) => row.id === id)?.row };
  }

  async function emptied(kind: "documents" | "comments"): Promise<void> {
    await setKeep(owner, { kind, keep: false });
    await vi.waitFor(async () => {
      const { kinds } = await owner.storage.read({ period: "30d" });
      expect(kinds.find((stored) => stored.kind === kind)?.policy.keep).toBe(
        false,
      );
      await expect(
        sync.livingOf(kind === "documents" ? "document" : "comment_thread"),
      ).resolves.toEqual([]);
    });
  }

  it("gives the organization an id of its own", () => {
    expect(organizationId).toMatch(UUID);
  });

  it("answers that nothing is reached while the organization has written nothing", async () => {
    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([{ name: "task.delete", args: {} }]),
      }),
    ).resolves.toEqual({
      results: [{ id: 1, status: "refused", code: "SYNC.UNKNOWN_MUTATION" }],
      lastMutationId: 1,
      reached: 0,
    });
  });

  it("writes a batch with the organization, the member as owner, and numbers that follow each other", async () => {
    const clientId = randomUUIDv7();
    const [taskId, threadId, commentId] = [
      randomUUIDv7(),
      randomUUIDv7(),
      randomUUIDv7(),
    ];
    const before = await sync.reached();

    const pushed = await owner.sync.push({
      clientId,
      mutations: numbered([
        taskSave(taskId),
        commentThreadSave(threadId, taskId),
        commentSave(commentId, threadId),
      ]),
    });

    expect(pushed).toEqual({
      results: [
        { id: 1, status: "applied", code: null },
        { id: 2, status: "applied", code: null },
        { id: 3, status: "applied", code: null },
      ],
      lastMutationId: 3,
      reached: before + 3,
    });
    const rows = [
      ...(await sync.rows("task", [taskId])),
      ...(await sync.rows("comment_thread", [threadId])),
      ...(await sync.rows("comment", [commentId])),
    ];
    expect(
      rows.map(({ id, org_id, owner: rowOwner, sync_seq }) => ({
        id,
        org_id,
        owner: rowOwner,
        sync_seq,
      })),
    ).toEqual([
      {
        id: taskId,
        org_id: organizationId,
        owner: ownerId,
        sync_seq: String(before + 1),
      },
      {
        id: threadId,
        org_id: organizationId,
        owner: ownerId,
        sync_seq: String(before + 2),
      },
      {
        id: commentId,
        org_id: organizationId,
        owner: ownerId,
        sync_seq: String(before + 3),
      },
    ]);
  });

  it("writes nothing again when a batch is replayed", async () => {
    const clientId = randomUUIDv7();
    const taskId = randomUUIDv7();
    const batch = numbered([
      taskSave(taskId),
      taskSave(taskId, { title: "Renamed" }),
    ]);
    await owner.sync.push({ clientId, mutations: batch });
    const written = await sync.rows("task", [taskId]);
    const reached = await sync.reached();

    const replayed = await owner.sync.push({
      clientId,
      mutations: numbered([
        taskSave(taskId, { title: "Not this one" }),
        taskSave(taskId, { title: "Nor this one" }),
      ]),
    });

    expect(replayed).toEqual({
      results: [
        { id: 1, status: "already-applied", code: null },
        { id: 2, status: "already-applied", code: null },
      ],
      lastMutationId: 2,
      reached,
    });
    await expect(sync.rows("task", [taskId])).resolves.toEqual(written);
    await expect(
      fixtures.query("select title from task where id = $1", [taskId]),
    ).resolves.toEqual([{ title: "Renamed" }]);
  });

  it("refuses a mutation in the middle of a batch, moves on, and gives the same refusal on a replay", async () => {
    const clientId = randomUUIDv7();
    const [firstTask, lastTask] = [randomUUIDv7(), randomUUIDv7()];
    const batch = numbered([
      taskSave(firstTask),
      { name: "task.delete", args: { id: firstTask } },
      taskSave(randomUUIDv7(), { title: "" }),
      commentSave(randomUUIDv7(), randomUUIDv7()),
      taskSave(lastTask),
    ]);
    const expected = {
      results: [
        { id: 1, status: "applied", code: null },
        { id: 2, status: "refused", code: "SYNC.UNKNOWN_MUTATION" },
        { id: 3, status: "refused", code: "SYNC.INVALID_ARGUMENTS" },
        { id: 4, status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
        { id: 5, status: "applied", code: null },
      ],
      lastMutationId: 5,
    };

    await expect(
      owner.sync.push({ clientId, mutations: batch }),
    ).resolves.toMatchObject(expected);
    await expect(
      owner.sync.push({ clientId, mutations: batch }),
    ).resolves.toMatchObject({
      ...expected,
      results: expected.results.map((result) =>
        result.status === "applied"
          ? { ...result, status: "already-applied" }
          : result,
      ),
    });
    await expect(
      sync.rows("task", [firstTask, lastTask]),
    ).resolves.toHaveLength(2);
  });

  it("refuses to overwrite a row another member owns in the middle of a batch, moves on, and gives the same refusal on a replay", async () => {
    const [taskId, alexTask] = [randomUUIDv7(), randomUUIDv7()];
    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([taskSave(taskId)]),
    });
    const written = await sync.rows("task", [taskId]);
    const clientId = randomUUIDv7();
    const batch = numbered([
      taskSave(taskId, { title: "Taken over" }),
      taskSave(alexTask),
    ]);

    await expect(
      alex.client.sync.push({ clientId, mutations: batch }),
    ).resolves.toMatchObject({
      results: [
        { id: 1, status: "refused", code: "SYNC.NOT_OWNER" },
        { id: 2, status: "applied", code: null },
      ],
      lastMutationId: 2,
    });
    await expect(
      alex.client.sync.push({ clientId, mutations: batch }),
    ).resolves.toMatchObject({
      results: [
        { id: 1, status: "refused", code: "SYNC.NOT_OWNER" },
        { id: 2, status: "already-applied", code: null },
      ],
      lastMutationId: 2,
    });
    await expect(sync.rows("task", [taskId])).resolves.toEqual(written);
    await expect(sync.rows("task", [alexTask])).resolves.toMatchObject([
      { owner: alex.memberId },
    ]);
  });

  it("gives a new row to the first of two members who push it at once, and refuses the other", async () => {
    const taskId = randomUUIDv7();
    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([taskSave()]),
    });
    const counter = await sync.lockCounter();
    try {
      const pushing = Promise.all([
        owner.sync.push({
          clientId: randomUUIDv7(),
          mutations: numbered([taskSave(taskId, { title: "By the owner" })]),
        }),
        alex.client.sync.push({
          clientId: randomUUIDv7(),
          mutations: numbered([taskSave(taskId, { title: "By Alex" })]),
        }),
      ]);
      await counter.waitForWaiters(2);
      await counter.release();
      const [byOwner, byAlex] = await pushing;

      const [first, second] = [byOwner.results[0], byAlex.results[0]];
      expect(
        [first?.status, second?.status].toSorted((a, b) =>
          String(a).localeCompare(String(b)),
        ),
      ).toEqual(["applied", "refused"]);
      const winner = first?.status === "applied" ? ownerId : alex.memberId;
      const refused = first?.status === "applied" ? second : first;
      expect(refused?.code).toBe("SYNC.NOT_OWNER");
      await expect(
        fixtures.query("select owner, title from task where id = $1", [taskId]),
      ).resolves.toEqual([
        {
          owner: winner,
          title: winner === ownerId ? "By the owner" : "By Alex",
        },
      ]);
    } finally {
      await counter.release();
    }
  });

  it("refuses a parent another member keeps private, but takes a parent shared with the organization or deleted", async () => {
    const [privateTask, sharedTask, deletedTask] = [
      randomUUIDv7(),
      randomUUIDv7(),
      randomUUIDv7(),
    ];
    const privateThread = commentThreadSave(randomUUIDv7(), sharedTask);
    await alex.client.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(privateTask, { visibility: "private" }),
        taskSave(sharedTask),
        {
          ...privateThread,
          args: { ...privateThread.args, visibility: "private" },
        },
      ]),
    });
    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(deletedTask, { deletedAt: "2026-11-02T10:00:00.000Z" }),
      ]),
    });

    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          commentThreadSave(randomUUIDv7(), privateTask),
          commentSave(randomUUIDv7(), String(privateThread.args.id)),
          commentThreadSave(randomUUIDv7(), sharedTask),
          commentThreadSave(randomUUIDv7(), deletedTask),
        ]),
      }),
    ).resolves.toMatchObject({
      results: [
        { id: 1, status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
        { id: 2, status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
        { id: 3, status: "applied", code: null },
        { id: 4, status: "applied", code: null },
      ],
    });
  });

  describe("a thread another member shares with the organization", () => {
    const RESOLVED_AT = "2026-11-03T10:00:00.000Z";
    let taskId: string;
    let threadId: string;

    async function resolution(): Promise<
      { owner: string; resolved_at: Date | null; resolved_by: string | null }[]
    > {
      return fixtures.query(
        "select owner, resolved_at, resolved_by from comment_thread where id = $1",
        [threadId],
      );
    }

    beforeAll(async () => {
      taskId = randomUUIDv7();
      threadId = randomUUIDv7();
      await alex.client.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          taskSave(taskId),
          commentThreadSave(threadId, taskId),
        ]),
      });
    });

    it("is resolved by any member, who the server names as the resolver, then reopened with no resolver", async () => {
      const clientId = randomUUIDv7();
      const resolve = numbered([commentThreadResolve(threadId, RESOLVED_AT)]);

      await expect(
        owner.sync.push({ clientId, mutations: resolve }),
      ).resolves.toMatchObject({
        results: [{ id: 1, status: "applied", code: null }],
      });
      await expect(resolution()).resolves.toEqual([
        {
          owner: alex.memberId,
          resolved_at: new Date(RESOLVED_AT),
          resolved_by: ownerId,
        },
      ]);

      const [resolved] = await sync.rows("comment_thread", [threadId]);
      await expect(
        owner.sync.push({ clientId, mutations: resolve }),
      ).resolves.toMatchObject({
        results: [{ id: 1, status: "already-applied" }],
      });
      await expect(sync.rows("comment_thread", [threadId])).resolves.toEqual([
        resolved,
      ]);

      await expect(
        owner.sync.push({
          clientId,
          mutations: [{ id: 2, ...commentThreadResolve(threadId, null) }],
        }),
      ).resolves.toMatchObject({
        results: [{ id: 2, status: "applied", code: null }],
      });
      await expect(resolution()).resolves.toEqual([
        { owner: alex.memberId, resolved_at: null, resolved_by: null },
      ]);
    });

    it("takes a comment from another member, who owns it", async () => {
      const commentId = randomUUIDv7();

      await expect(
        owner.sync.push({
          clientId: randomUUIDv7(),
          mutations: numbered([commentSave(commentId, threadId)]),
        }),
      ).resolves.toMatchObject({
        results: [{ id: 1, status: "applied", code: null }],
      });
      await expect(sync.rows("comment", [commentId])).resolves.toMatchObject([
        { owner: ownerId },
      ]);
    });

    it("refuses to resolve a thread kept private, one of another organization or a deleted one, as a row the member does not see", async () => {
      const privateThread = commentThreadSave(randomUUIDv7(), taskId);
      const elsewhere = randomUUIDv7();
      const deleted = commentThreadSave(randomUUIDv7(), taskId);
      await alex.client.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          {
            ...privateThread,
            args: { ...privateThread.args, visibility: "private" },
          },
          commentThreadSave(elsewhere, taskId),
          {
            ...deleted,
            args: { ...deleted.args, deletedAt: "2026-11-02T10:00:00.000Z" },
          },
        ]),
      });
      await fixtures.query(
        "update comment_thread set org_id = $1 where id = $2",
        [randomUUIDv7(), elsewhere],
      );

      await expect(
        owner.sync.push({
          clientId: randomUUIDv7(),
          mutations: numbered([
            commentThreadResolve(String(privateThread.args.id), RESOLVED_AT),
            commentThreadResolve(elsewhere, RESOLVED_AT),
            commentThreadResolve(String(deleted.args.id), RESOLVED_AT),
          ]),
        }),
      ).resolves.toMatchObject({
        results: [
          { id: 1, status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
          { id: 2, status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
          { id: 3, status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
        ],
      });
    });
  });

  it("fails a replay whose kept refusal holds a code this server does not know", async () => {
    const clientId = randomUUIDv7();
    await fixtures.query(
      "insert into sync_client (id, member_id, last_mutation_id, created_at, updated_at) values ($1, $2, '1', now(), now())",
      [clientId, ownerId],
    );
    await fixtures.query(
      "insert into sync_refused_mutation (client_id, mutation_id, code, refused_at) values ($1, '1', 'SYNC.RETIRED', now())",
      [clientId],
    );

    await expect(
      owner.sync.push({ clientId, mutations: numbered([taskSave()]) }),
    ).rejects.toMatchObject({ status: 500 });
  });

  it("refuses a gap with the last mutation it applied for that client", async () => {
    const clientId = randomUUIDv7();

    await expect(
      owner.sync.push({ clientId, mutations: numbered([taskSave()], 2) }),
    ).rejects.toMatchObject({
      code: "SYNC.MUTATION_OUT_OF_ORDER",
      status: 409,
      data: { lastMutationId: 0 },
    });
    await expect(
      owner.sync.push({
        clientId,
        mutations: [
          { id: 1, ...taskSave() },
          { id: 3, ...taskSave() },
        ],
      }),
    ).rejects.toMatchObject({
      code: "SYNC.MUTATION_OUT_OF_ORDER",
      status: 409,
      data: { lastMutationId: 1 },
    });
  });

  it("refuses a client another member pushed from", async () => {
    const clientId = randomUUIDv7();
    await owner.sync.push({ clientId, mutations: numbered([taskSave()]) });

    await expect(
      alex.client.sync.push({
        clientId,
        mutations: numbered([taskSave()], 2),
      }),
    ).rejects.toMatchObject({ code: "SYNC.CLIENT_NOT_YOURS", status: 403 });
  });

  it("writes a batch pushed twice at once a single time", async () => {
    const clientId = randomUUIDv7();
    const taskIds = [randomUUIDv7(), randomUUIDv7(), randomUUIDv7()];
    const batch = numbered([
      taskSave(taskIds[0]),
      commentSave(randomUUIDv7(), randomUUIDv7()),
      ...taskIds.slice(1).map((id) => taskSave(id)),
    ]);
    const before = await sync.reached();

    const pushes = await Promise.all([
      owner.sync.push({ clientId, mutations: batch }),
      owner.sync.push({ clientId, mutations: batch }),
    ]);

    const results = pushes.flatMap((pushed) => pushed.results);
    expect(
      results.filter((result) => result.status === "applied"),
    ).toHaveLength(3);
    expect(results.filter((result) => result.id === 2)).toEqual([
      { id: 2, status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
      { id: 2, status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
    ]);
    await expect(sync.reached()).resolves.toBe(before + 3);
    const rows = await sync.rows("task", taskIds);
    expect(rows.map((row) => Number(row.sync_seq))).toEqual([
      before + 1,
      before + 2,
      before + 3,
    ]);
  });

  it("refuses a batch of more than 100 mutations", async () => {
    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered(Array.from({ length: 101 }, () => taskSave())),
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("writes a thread whose anchor is as long as the contract allows", async () => {
    const taskId = randomUUIDv7();
    const thread = commentThreadSave(randomUUIDv7(), taskId);
    const anchor = {
      unit: "code",
      exact: "x".repeat(SYNC_ANCHOR_EXACT_MAX),
      prefix: null,
      suffix: null,
    };

    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          taskSave(taskId),
          { ...thread, args: { ...thread.args, anchor } },
        ]),
      }),
    ).resolves.toMatchObject({
      results: [
        { id: 1, status: "applied" },
        { id: 2, status: "applied" },
      ],
    });
  });

  it("writes a document whose content is stored, and refuses one with no task, no content, a refused path or too many bytes", async () => {
    const content = `# Plan ${randomUUIDv7()}\n`;
    const missing = `# Never uploaded ${randomUUIDv7()}\n`;
    await owner.documents.upload({
      query: { hash: contentHashOf(content) },
      body: new File([content], "document", {
        type: "application/octet-stream",
      }),
    });
    const taskId = randomUUIDv7();
    const [saved, removed] = [randomUUIDv7(), randomUUIDv7()];
    const tooLarge = documentSave({
      id: randomUUIDv7(),
      taskId,
      content,
    });

    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          taskSave(taskId),
          documentSave({ id: saved, taskId, content }),
          documentSave({ id: randomUUIDv7(), taskId: randomUUIDv7(), content }),
          documentSave({
            id: randomUUIDv7(),
            taskId,
            content: missing,
          }),
          documentSave(
            { id: randomUUIDv7(), taskId, content },
            { path: ".verdikt/tasks/fix-login/../plan.md" },
          ),
          {
            ...tooLarge,
            args: {
              ...tooLarge.args,
              size: DEFAULT_DOCUMENT_SETTINGS.maxBytes + 1,
            },
          },
          documentSave(
            { id: removed, taskId, content: missing },
            { deletedAt: new Date().toISOString() },
          ),
        ]),
      }),
    ).resolves.toMatchObject({
      results: [
        { status: "applied" },
        { status: "applied" },
        { status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
        { status: "refused", code: "SYNC.BLOB_NOT_FOUND" },
        { status: "refused", code: "SYNC.INVALID_ARGUMENTS" },
        { status: "refused", code: "SYNC.INVALID_ARGUMENTS" },
        { status: "applied" },
      ],
    });
    await expect(sync.rows("document", [saved, removed])).resolves.toHaveLength(
      2,
    );
  });

  it("writes an image and a PDF the settings keep, refuses a PDF once they no longer keep PDFs, and still applies its deletion", async () => {
    const content = `%PDF-1.7 ${randomUUIDv7()}`;
    await owner.documents.upload({
      query: { hash: contentHashOf(content), kind: "pdf" },
      body: new File([content], "document", { type: "application/pdf" }),
    });
    const taskId = randomUUIDv7();
    const [image, pdf, refused, deleted] = [
      randomUUIDv7(),
      randomUUIDv7(),
      randomUUIDv7(),
      randomUUIDv7(),
    ];
    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([taskSave(taskId)]),
    });

    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          documentSave(
            { id: image, taskId, content },
            { path: ".verdikt/tasks/fix-login/screen.png" },
          ),
          documentSave(
            { id: pdf, taskId, content },
            { path: ".verdikt/tasks/fix-login/spec.pdf" },
          ),
        ]),
      }),
    ).resolves.toMatchObject({
      results: [{ status: "applied" }, { status: "applied" }],
    });

    await fixtures.query(
      "insert into server_setting (name, value, created_at) values ('document-settings', $1, now())",
      [
        JSON.stringify({
          v: 1,
          value: { keptKinds: ["markdown", "html", "image"], maxBytes: 1024 },
        }),
      ],
    );
    try {
      await expect(
        owner.sync.push({
          clientId: randomUUIDv7(),
          mutations: numbered([
            documentSave(
              { id: refused, taskId, content },
              { path: ".verdikt/tasks/fix-login/other.pdf" },
            ),
            documentSave(
              { id: deleted, taskId, content },
              {
                path: ".verdikt/tasks/fix-login/old.pdf",
                deletedAt: new Date().toISOString(),
              },
            ),
          ]),
        }),
      ).resolves.toMatchObject({
        results: [
          { status: "refused", code: "SYNC.INVALID_ARGUMENTS" },
          { status: "applied" },
        ],
      });
    } finally {
      await fixtures.query(
        "delete from server_setting where name = 'document-settings'",
      );
    }
    await expect(
      sync.rows("document", [image, pdf, refused, deleted]),
    ).resolves.toHaveLength(3);
  });

  it("refuses a document on a task another member owns, even one shared with the organization, and writes nothing", async () => {
    const content = `# Alex's plan ${randomUUIDv7()}\n`;
    await owner.documents.upload({
      query: { hash: contentHashOf(content) },
      body: new File([content], "document", {
        type: "application/octet-stream",
      }),
    });
    const [sharedTask, privateTask] = [randomUUIDv7(), randomUUIDv7()];
    await alex.client.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(sharedTask),
        taskSave(privateTask, { visibility: "private" }),
      ]),
    });
    const [onShared, onPrivate] = [randomUUIDv7(), randomUUIDv7()];

    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          documentSave({ id: onShared, taskId: sharedTask, content }),
          documentSave({ id: onPrivate, taskId: privateTask, content }),
        ]),
      }),
    ).resolves.toMatchObject({
      results: [
        { status: "refused", code: "SYNC.NOT_OWNER" },
        { status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
      ],
    });
    await expect(
      sync.rows("document", [onShared, onPrivate]),
    ).resolves.toHaveLength(0);
  });

  it("writes the activity of a task its member owns as one row it overwrites, with a run status it does not know kept as it came, and refuses the activity of a task another member owns or one it does not see", async () => {
    const [mine, alexShared, alexPrivate] = [
      randomUUIDv7(),
      randomUUIDv7(),
      randomUUIDv7(),
    ];
    await alex.client.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(alexShared),
        taskSave(alexPrivate, { visibility: "private" }),
      ]),
    });

    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          taskSave(mine),
          taskActivitySave(mine),
          taskActivitySave(mine, { runStatus: "paused" }),
          taskActivitySave(alexShared),
          taskActivitySave(alexPrivate),
        ]),
      }),
    ).resolves.toMatchObject({
      results: [
        { status: "applied" },
        { status: "applied" },
        { status: "applied" },
        { status: "refused", code: "SYNC.NOT_OWNER" },
        { status: "refused", code: "SYNC.PARENT_NOT_FOUND" },
      ],
    });
    await expect(
      sync.rows("task_activity", [mine, alexShared, alexPrivate]),
    ).resolves.toMatchObject([{ id: mine, owner: ownerId }]);
    await expect(sync.runStatusOf(mine)).resolves.toBe("paused");
  });

  it("writes an automation as one row its member overwrites, and refuses the one another member owns", async () => {
    const [mine, theirs] = [randomUUIDv7(), randomUUIDv7()];
    await alex.client.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([automationSave(theirs)]),
    });

    await expect(
      owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([
          automationSave(mine),
          automationSave(mine, { enabled: false }),
          automationSave(theirs, { name: "Taken" }),
          automationSave(randomUUIDv7(), { inputs: { token: "s3cret" } }),
        ]),
      }),
    ).resolves.toMatchObject({
      results: [
        { status: "applied" },
        { status: "applied" },
        { status: "refused", code: "SYNC.NOT_OWNER" },
        { status: "refused", code: "SYNC.INVALID_ARGUMENTS" },
      ],
    });
    await expect(sync.rows("automation_copy", [mine, theirs])).resolves.toEqual(
      [
        expect.objectContaining({ id: theirs, owner: alex.memberId }),
        expect.objectContaining({ id: mine, owner: ownerId }),
      ],
    );
  });

  it("leaves an automation to the computer that took it over last, whatever an earlier one still sends", async () => {
    const id = randomUUIDv7();
    const pulled = async (): Promise<unknown> =>
      (await owner.sync.pull({ after: 0 })).changes.find(
        ({ row }) => row.id === id,
      )?.row;
    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        automationSave(id),
        automationSave(id, { deviceId: "device-2", takeOvers: 1 }),
        automationSave(id, { name: "Late", enabled: false }),
      ]),
    });

    expect(await pulled()).toMatchObject({
      name: "Late",
      deviceId: "device-2",
      enabled: true,
      takeOvers: 1,
    });

    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([automationSave(id, { takeOvers: 2 })]),
    });
    expect(await pulled()).toMatchObject({
      deviceId: "device-1",
      takeOvers: 2,
    });
  });

  it("keeps the trigger of an automation an older app saves without one, and removes it for an app that says so", async () => {
    const id = randomUUIDv7();
    const trigger = {
      kind: "tool",
      tool: { level: "personal", name: "ready-tickets" },
      values: { team: "platform" },
    };
    const saved = async (
      overrides: Record<string, unknown>,
    ): Promise<unknown> => {
      await owner.sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([automationSave(id, overrides)]),
      });
      return (await owner.sync.pull({ after: 0 })).changes.find(
        ({ row }) => row.id === id,
      )?.row;
    };

    expect(await saved({})).toMatchObject({ trigger: null });
    expect(await saved({ cron: "0 0 30 2 *", trigger })).toMatchObject({
      trigger,
    });
    expect(await saved({ name: "Renamed", cron: "0 9 * * *" })).toMatchObject({
      name: "Renamed",
      cron: "0 9 * * *",
      trigger,
    });
    expect(
      await saved({ deletedAt: "2026-11-21T10:00:00.000Z" }),
    ).toMatchObject({ deletedAt: "2026-11-21T10:00:00.000Z", trigger });
    expect(await saved({ trigger: null })).toMatchObject({
      deletedAt: null,
      trigger: null,
    });
  });

  it.each([
    { declared: true, body: "says its length" },
    { declared: false, body: "comes in chunks" },
  ])(
    "refuses a body over 8 MiB that $body, with a 413 or by closing the connection",
    async ({ declared }) => {
      await expect(
        statusOfUpload(baseUrl, { token: ownerToken, declared }),
      ).resolves.toBeOneOf([413, "closed"]);
    },
  );

  describe("what a policy of the organization deletes", () => {
    const REWRITTEN = "2026-11-20T10:00:00.000Z";
    let taskId: string;

    async function isStored(content: string): Promise<boolean> {
      const [result] = await statusesOf([
        documentSave({ id: randomUUIDv7(), taskId, content }),
      ]);
      return result === "applied";
    }

    beforeAll(async () => {
      taskId = randomUUIDv7();
      await statusesOf([taskSave(taskId)]);
    });

    it("stays deleted when a device sends the same document again, its date rewritten or not, and its content is erased again", async () => {
      const content = `# Same ${randomUUIDv7()}`;
      const save = documentSave({ id: randomUUIDv7(), taskId, content });
      await uploadDocument(owner, content);
      await statusesOf([save]);
      await emptied("documents");
      await setKeep(owner, { kind: "documents", keep: true });

      for (const again of [save, dated(save, REWRITTEN)]) {
        await uploadDocument(owner, content);
        await expect(statusesOf([again])).resolves.toEqual(["applied"]);
        await expect(pulledRow(String(save.args.id))).resolves.toMatchObject({
          deletedAt: expect.any(String),
        });
      }
      const { updatedAt } = await pulledRow(String(save.args.id));
      expect(updatedAt).not.toBe(REWRITTEN);

      await expect(isStored(content)).resolves.toBe(false);
    });

    it("comes back when its author writes a new content", async () => {
      const id = randomUUIDv7();
      const first = `# First ${randomUUIDv7()}`;
      const next = `# Next ${randomUUIDv7()}`;
      await uploadDocument(owner, first);
      await statusesOf([documentSave({ id, taskId, content: first })]);
      await emptied("documents");
      await setKeep(owner, { kind: "documents", keep: true });
      await uploadDocument(owner, next);

      const save = dated(
        documentSave({ id, taskId, content: next }),
        REWRITTEN,
      );
      await expect(statusesOf([save])).resolves.toEqual(["applied"]);

      await expect(pulledRow(id)).resolves.toMatchObject({
        deletedAt: null,
        contentHash: contentHashOf(next),
        updatedAt: REWRITTEN,
      });
      await statusesOf([dated(save, "2026-11-21T10:00:00.000Z")]);
      await expect(pulledRow(id)).resolves.toMatchObject({ deletedAt: null });
    });

    it("takes what is done to a deleted thread, and keeps it deleted: a comment, the thread again, a resolve", async () => {
      const [threadId, first, reply] = [
        randomUUIDv7(),
        randomUUIDv7(),
        randomUUIDv7(),
      ];
      const thread = commentThreadSave(threadId, taskId);
      await statusesOf([thread, commentSave(first, threadId)]);
      await emptied("comments");
      await setKeep(owner, { kind: "comments", keep: true });

      await expect(
        statusesOf([dated(thread, REWRITTEN), commentSave(first, threadId)]),
      ).resolves.toEqual(["applied", "applied"]);
      await expect(
        statusesOf(
          [
            commentSave(reply, threadId),
            commentThreadResolve(threadId, REWRITTEN),
          ],
          alex.client,
        ),
      ).resolves.toEqual(["applied", "applied"]);

      for (const id of [first, reply]) {
        await expect(pulledRow(id)).resolves.toMatchObject({
          body: "",
          deletedAt: expect.any(String),
        });
      }
      const seen = await pulledRow(threadId);
      expect(seen).toMatchObject({ deletedAt: expect.any(String) });
      expect(seen).not.toMatchObject({ updatedAt: REWRITTEN });
      expect(seen).not.toMatchObject({ anchor: { exact: "The plan" } });
    });

    it("takes every document and comment while the organization keeps none, and keeps none", async () => {
      await emptied("documents");
      await emptied("comments");
      const content = `# Kept nowhere ${randomUUIDv7()}`;
      const [documentId, threadId, commentId] = [
        randomUUIDv7(),
        randomUUIDv7(),
        randomUUIDv7(),
      ];
      await uploadDocument(owner, content);

      await expect(
        statusesOf([
          documentSave({ id: documentId, taskId, content }),
          commentThreadSave(threadId, taskId),
          commentSave(commentId, threadId),
        ]),
      ).resolves.toEqual(["applied", "applied", "applied"]);

      for (const id of [documentId, threadId, commentId]) {
        await expect(pulledRow(id)).resolves.toMatchObject({
          deletedAt: expect.any(String),
        });
      }
      await expect(pulledRow(commentId)).resolves.toMatchObject({ body: "" });
      await setKeep(owner, { kind: "documents", keep: true });
      await setKeep(owner, { kind: "comments", keep: true });
      await expect(isStored(content)).resolves.toBe(false);
    });
  });

  it("refuses a push without a session", async () => {
    await expect(
      serverClient(baseUrl).sync.push({
        clientId: randomUUIDv7(),
        mutations: numbered([taskSave()]),
      }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });

  it("keeps the organization id when the server restarts on the same database", async () => {
    await running.shift()?.close();
    const restarted = await startServer();
    running.push(restarted.app);

    const account = await serverClient(
      restarted.baseUrl,
      ownerToken,
    ).account.me();

    expect(account.organization.id).toBe(organizationId);
  });
});

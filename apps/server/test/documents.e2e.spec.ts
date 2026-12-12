import { randomUUIDv7 } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import {
  DEFAULT_DOCUMENT_SETTINGS,
  DOCUMENT_KINDS,
  type DocumentKind,
  type DocumentSettings,
} from "@repo/server-contract/document-path";
import { SERVER_API_PREFIX } from "@repo/server-contract/index";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import {
  contentHashOf,
  documentSave,
  numbered,
  taskSave,
  type UnnumberedMutation,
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

const PLAN = "# The plan\n\nShip the login fix, then the docs. Ça marche.\n";

function fileOf(content: string | Uint8Array): File {
  return new File([content], "document", {
    type: "application/octet-stream",
  });
}

async function pushAll(
  client: ServerClient,
  mutations: UnnumberedMutation[],
): Promise<(string | null)[]> {
  const pushed = await client.sync.push({
    clientId: randomUUIDv7(),
    mutations: numbered(mutations),
  });
  return pushed.results.map((result) => result.code);
}

describe("a document's content, sent by hash and read back by its row", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let ownerToken: string;
  let alex: Joined;
  let fixtures: AccountsFixtures;

  async function keeping<T>(
    settings: DocumentSettings,
    run: () => Promise<T>,
  ): Promise<T> {
    await fixtures.query(
      "insert into server_setting (name, value, created_at) values ('document-settings', $1, now())",
      [JSON.stringify({ v: 1, value: settings })],
    );
    try {
      return await run();
    } finally {
      await fixtures.query(
        "delete from server_setting where name = 'document-settings'",
      );
    }
  }

  async function readRaw(
    documentId: string,
    kinds: readonly string[] = DOCUMENT_KINDS,
  ): Promise<Response> {
    const named = kinds.map((kind, at) => `&kinds[${String(at)}]=${kind}`);
    return fetch(
      `${baseUrl}${SERVER_API_PREFIX}/documents/content?id=${documentId}${named.join("")}`,
      { headers: { authorization: `Bearer ${ownerToken}` } },
    );
  }

  async function savedAs(
    bytes: Uint8Array,
    { kind, name }: { kind: DocumentKind; name: string },
  ): Promise<string> {
    const taskId = randomUUIDv7();
    const documentId = randomUUIDv7();
    await owner.documents.upload({
      query: { hash: contentHashOf(bytes), kind },
      body: fileOf(bytes),
    });
    await expect(
      pushAll(owner, [
        taskSave(taskId),
        documentSave(
          { id: documentId, taskId, content: bytes },
          { path: `.verdikt/tasks/fix-login/${name}` },
        ),
      ]),
    ).resolves.toEqual([null, null]);
    return documentId;
  }

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    fixtures = new AccountsFixtures(container.getConnectionUri());
    ({ sessionToken: ownerToken } = await fixtures.signUpOwner(
      serverClient(baseUrl),
    ));
    owner = serverClient(baseUrl, ownerToken);
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("gives back the same bytes, as plain text the browser never sniffs", async () => {
    const taskId = randomUUIDv7();
    const documentId = randomUUIDv7();
    await expect(
      owner.documents.upload({
        query: { hash: contentHashOf(PLAN) },
        body: fileOf(PLAN),
      }),
    ).resolves.toEqual({ stored: true });
    await expect(
      pushAll(owner, [
        taskSave(taskId),
        documentSave({ id: documentId, taskId, content: PLAN }),
      ]),
    ).resolves.toEqual([null, null]);

    const response = await fetch(
      `${baseUrl}${SERVER_API_PREFIX}/documents/content?id=${documentId}`,
      { headers: { authorization: `Bearer ${ownerToken}` } },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/plain;charset=utf-8",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-verdikt-document-type")).toBe("markdown");
    expect(await response.text()).toBe(PLAN);

    const read = await alex.client.documents.read({ id: documentId });
    expect(read.headers["x-verdikt-document-type"]).toBe("markdown");
    expect(await read.body.text()).toBe(PLAN);
  });

  it.each([
    {
      what: "an image",
      name: "screen.png",
      kind: "image",
      mediaType: "image/png",
    },
    {
      what: "a drawing",
      name: "flow.svg",
      kind: "image",
      mediaType: "image/svg+xml",
    },
    {
      what: "a PDF",
      name: "spec.pdf",
      kind: "pdf",
      mediaType: "application/pdf",
    },
  ] as const)(
    "gives back $what as its own media type, sandboxed and never shown inline",
    async ({ name, kind, mediaType }) => {
      const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
      const taskId = randomUUIDv7();
      const documentId = randomUUIDv7();
      await expect(
        owner.documents.upload({
          query: { hash: contentHashOf(bytes), kind },
          body: fileOf(bytes),
        }),
      ).resolves.toEqual({ stored: true });
      await expect(
        pushAll(owner, [
          taskSave(taskId),
          documentSave(
            { id: documentId, taskId, content: bytes },
            { path: `.verdikt/tasks/fix-login/${name}` },
          ),
        ]),
      ).resolves.toEqual([null, null]);

      const response = await readRaw(documentId);

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(mediaType);
      expect(response.headers.get("content-security-policy")).toBe(
        "sandbox; default-src 'none'",
      );
      expect(response.headers.get("content-disposition")).toBe("attachment");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("x-verdikt-document-type")).toBe(kind);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    },
  );

  it("serves only Markdown and HTML to an app that does not name the kinds it reads, as an app of before images and PDFs", async () => {
    const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x01, 0xfe]);
    const documentId = await savedAs(bytes, {
      kind: "image",
      name: "screen.png",
    });

    await expect(
      alex.client.documents.read({ id: documentId }),
    ).rejects.toMatchObject({ code: "DOCUMENTS.NOT_FOUND", status: 404 });
    expect((await readRaw(documentId, [])).status).toBe(404);
    expect((await readRaw(documentId, ["markdown", "html"])).status).toBe(404);
    const read = await alex.client.documents.read({
      id: documentId,
      kinds: ["markdown", "html", "image"],
    });
    expect(read.headers["x-verdikt-document-type"]).toBe("image");
    expect(new Uint8Array(await read.body.arrayBuffer())).toEqual(bytes);
  });

  it("never serves as Markdown a content sent as another kind that is not text", async () => {
    const bytes = Uint8Array.from([0x23, 0x20, 0xff, 0x00, 0xfe]);
    const documentId = await savedAs(bytes, { kind: "pdf", name: "notes.md" });

    expect((await readRaw(documentId)).status).toBe(404);
  });

  it("never serves as HTML a content sent as another kind that is not text", async () => {
    const bytes = Uint8Array.from([0x3c, 0x70, 0x3e, 0xff, 0x00, 0xfd]);
    const documentId = await savedAs(bytes, {
      kind: "image",
      name: "page.html",
    });

    expect((await readRaw(documentId)).status).toBe(404);
  });

  it("gives back any other file as bytes once the settings keep other files", async () => {
    const bytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x00]);
    const taskId = randomUUIDv7();
    const documentId = randomUUIDv7();

    const response = await keeping(
      {
        keptKinds: [...DEFAULT_DOCUMENT_SETTINGS.keptKinds, "other-file"],
        maxBytes: 1024,
      },
      async () => {
        await owner.documents.upload({
          query: { hash: contentHashOf(bytes), kind: "other-file" },
          body: fileOf(bytes),
        });
        await pushAll(owner, [
          taskSave(taskId),
          documentSave(
            { id: documentId, taskId, content: bytes },
            { path: ".verdikt/tasks/fix-login/data.zip" },
          ),
        ]);
        return readRaw(documentId);
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "application/octet-stream",
    );
    expect(response.headers.get("x-verdikt-document-type")).toBe("other-file");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("refuses an upload of a kind the settings do not keep, or larger than they keep", async () => {
    const pdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const image = new Uint8Array(2048);

    await keeping(
      { keptKinds: ["markdown", "image"], maxBytes: 1024 },
      async () => {
        await expect(
          owner.documents.upload({
            query: { hash: contentHashOf(pdf), kind: "pdf" },
            body: fileOf(pdf),
          }),
        ).rejects.toMatchObject({
          code: "DOCUMENTS.KIND_NOT_KEPT",
          status: 400,
        });
        await expect(
          owner.documents.upload({
            query: { hash: contentHashOf(image), kind: "image" },
            body: fileOf(image),
          }),
        ).rejects.toMatchObject({ code: "DOCUMENTS.TOO_LARGE", status: 400 });
      },
    );
  });

  it("takes a 30 MiB upload when the settings keep that size", async () => {
    const bytes = new Uint8Array(30 * 1024 * 1024).fill(0x41);

    await keeping(
      { keptKinds: ["pdf"], maxBytes: 100 * 1024 * 1024 },
      async () => {
        await expect(
          owner.documents.upload({
            query: { hash: contentHashOf(bytes), kind: "pdf" },
            body: fileOf(bytes),
          }),
        ).resolves.toEqual({ stored: true });
      },
    );
  });

  it("tells a signed-in member which kinds and size the server keeps", async () => {
    await expect(owner.account.me()).resolves.toMatchObject({
      organization: { documents: DEFAULT_DOCUMENT_SETTINGS },
    });
    await keeping({ keptKinds: ["markdown"], maxBytes: 2048 }, async () => {
      await expect(owner.account.me()).resolves.toMatchObject({
        organization: {
          documents: { keptKinds: ["markdown", "html"], maxBytes: 2048 },
        },
      });
    });
  });

  it("lists and reads only the live documents a member may see", async () => {
    const taskId = randomUUIDv7();
    const [shared, mine, gone] = [
      randomUUIDv7(),
      randomUUIDv7(),
      randomUUIDv7(),
    ];
    await owner.documents.upload({
      query: { hash: contentHashOf(PLAN) },
      body: fileOf(PLAN),
    });
    await pushAll(owner, [
      taskSave(taskId),
      documentSave({ id: shared, taskId, content: PLAN }),
      documentSave(
        { id: mine, taskId, content: PLAN },
        { path: ".verdikt/tasks/fix-login/notes.md", visibility: "private" },
      ),
      documentSave(
        { id: gone, taskId, content: PLAN },
        {
          path: ".verdikt/tasks/fix-login/old.md",
          deletedAt: "2026-11-02T10:00:00.000Z",
        },
      ),
    ]);

    const idsOf = async (client: ServerClient): Promise<string[]> =>
      (await client.documents.list({ taskId })).documents.map(({ id }) => id);

    await expect(idsOf(owner)).resolves.toEqual([mine, shared]);
    await expect(idsOf(alex.client)).resolves.toEqual([shared]);
    await expect(
      alex.client.documents.read({ id: mine }),
    ).rejects.toMatchObject({ code: "DOCUMENTS.NOT_FOUND", status: 404 });
    await expect(owner.documents.read({ id: gone })).rejects.toMatchObject({
      code: "DOCUMENTS.NOT_FOUND",
      status: 404,
    });
  });

  it("answers the same when the content is already there", async () => {
    const upload = {
      query: { hash: contentHashOf(PLAN) },
      body: fileOf(PLAN),
    };
    await owner.documents.upload(upload);

    await expect(owner.documents.upload(upload)).resolves.toEqual({
      stored: true,
    });
  });

  it("refuses content that does not have the hash it is sent under", async () => {
    await expect(
      owner.documents.upload({
        query: { hash: contentHashOf("another text") },
        body: fileOf(PLAN),
      }),
    ).rejects.toMatchObject({ code: "DOCUMENTS.HASH_MISMATCH", status: 400 });
  });

  it.each([
    ["is not UTF-8", Uint8Array.from([0x23, 0x20, 0xff, 0xfe])],
    ["holds a NUL", Uint8Array.from([0x23, 0x00, 0x41])],
  ])("refuses content that %s", async (_why, bytes) => {
    await expect(
      owner.documents.upload({
        query: { hash: contentHashOf(bytes) },
        body: fileOf(bytes),
      }),
    ).rejects.toMatchObject({ code: "DOCUMENTS.NOT_TEXT", status: 400 });
  });

  it("refuses an upload from someone signed out", async () => {
    await expect(
      serverClient(baseUrl).documents.upload({
        query: { hash: contentHashOf(PLAN) },
        body: fileOf(PLAN),
      }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });
});

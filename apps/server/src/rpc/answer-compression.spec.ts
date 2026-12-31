import { randomBytes } from "node:crypto";
import { type IncomingMessage, createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { buffer } from "node:stream/consumers";
import { gunzipSync } from "node:zlib";

import type { CommandBus, QueryBus } from "@nestjs/cqrs";
import { isContractProcedure } from "@orpc/contract";
import { implement } from "@orpc/server";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { serverContract } from "@repo/server-contract/index";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AnswerCompression } from "~/rpc/answer-compression";
import type { ServerContext } from "~/rpc/server.context";
import { ServerRpcHandler } from "~/rpc/server.handler";

const KIB = 1024;

const MIB = 1024 * KIB;

const ID = "0190a3c2-7b1e-7c00-8000-0000000000d1";

const PULL = { method: "POST", path: "/sync/pull", body: { after: 0 } };

const DOCUMENT = { method: "GET", path: `/documents/content?id=${ID}` };

const contract = {
  sync: { pull: serverContract.sync.pull },
  documents: { read: serverContract.documents.read },
  conversations: { readChunk: serverContract.conversations.readChunk },
  links: { accept: serverContract.links.accept },
  devices: { list: serverContract.devices.list },
};

interface Asked {
  method: string;
  path: string;
  body?: unknown;
}

interface Answered {
  headers: IncomingMessage["headers"];
  status: number;
  sent: Buffer;
}

function procedurePaths(router: object, path: string[] = []): string[][] {
  return Object.entries(router).flatMap(([key, child]: [string, object]) =>
    isContractProcedure(child)
      ? [[...path, key]]
      : procedurePaths(child, [...path, key]),
  );
}

function prose(bytes: number): string {
  return "The review of the plan found two steps in the wrong order. "
    .repeat(Math.ceil(bytes / 59))
    .slice(0, bytes);
}

describe("the answers the server compresses", () => {
  const served = { text: "", file: new File([], "document") };
  const os = implement(contract).$context<ServerContext>();
  const handler = new ServerRpcHandler({
    router: os.router({
      sync: {
        pull: os.sync.pull.handler(() => ({
          changes: [
            {
              seq: 1,
              table: "comment",
              row: { body: served.text },
            },
          ],
          cursor: 1,
          reached: 1,
          more: false,
        })),
      },
      documents: {
        read: os.documents.read.handler(() => ({
          headers: {
            "x-content-type-options": "nosniff" as const,
            "cache-control": "no-store" as const,
            "x-verdikt-document-type": "markdown" as const,
            "content-disposition": "attachment",
          },
          body: served.file,
        })),
      },
      conversations: {
        readChunk: os.conversations.readChunk.handler(() => ({
          headers: {
            "x-content-type-options": "nosniff" as const,
            "cache-control": "no-store" as const,
            "content-disposition": "attachment",
            "x-verdikt-chunk-hash": "a".repeat(64),
          },
          body: served.file,
        })),
      },
      links: {
        accept: os.links.accept.handler(() => ({
          sessionToken: served.text,
          expiresAt: "2026-12-30T00:00:00.000Z",
          member: {
            id: "m1",
            name: "alex",
            email: "alex@northwind.dev",
            role: "member" as const,
          },
        })),
      },
      devices: {
        list: os.devices.list.handler(() => ({
          devices: [
            {
              id: "d1",
              name: served.text,
              appVersion: null,
              signedInAt: "2026-12-30T00:00:00.000Z",
              lastActiveAt: "2026-12-30T00:00:00.000Z",
              current: true,
            },
          ],
        })),
      },
    }),
    queryBus: {} as QueryBus,
    commandBus: {} as CommandBus,
    migrations: { isMigrated: () => true },
    access: { decide: () => "allowed" },
    viewers: { resolveViewer: () => Promise.resolve(null) },
    rateLimiter: { take: () => null },
    logger: new LoggingService(new FakeLoggerAdapter()),
  });
  const server = createServer((incoming, response) => {
    void handler.handle(incoming, response);
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  });

  function open(
    { method, path, body }: Asked,
    acceptEncoding: string | null,
  ): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      request(
        {
          host: "127.0.0.1",
          port: (server.address() as AddressInfo).port,
          path: `/api/v1${path}`,
          method,
          headers: {
            "content-type": "application/json",
            ...(acceptEncoding === null
              ? {}
              : { "accept-encoding": acceptEncoding }),
          },
        },
        resolve,
      )
        .on("error", reject)
        .end(body === undefined ? undefined : JSON.stringify(body));
    });
  }

  async function ask(
    asked: Asked,
    acceptEncoding: string | null = "gzip, deflate",
  ): Promise<Answered> {
    const response = await open(asked, acceptEncoding);
    return {
      headers: response.headers,
      status: response.statusCode ?? 0,
      sent: await buffer(response),
    };
  }

  it("sends a pulled page as gzip, with the length of what it sends and no ETag", async () => {
    served.text = prose(200 * KIB);

    const compressed = await ask(PULL);
    const plain = await ask(PULL, null);

    expect(compressed.headers).toMatchObject({
      "content-type": "application/json",
      "content-encoding": "gzip",
      "content-length": String(compressed.sent.length),
      vary: "accept-encoding",
    });
    expect(compressed.headers).not.toHaveProperty("etag");
    expect(compressed.sent.length).toBeLessThan(plain.sent.length / 5);
    expect(gunzipSync(compressed.sent)).toEqual(plain.sent);
  });

  it.each([null, "identity", "br", "gzip;q=0", "gzip;q=yes"])(
    "sends the same page plain to a client that sends %j",
    async (acceptEncoding) => {
      served.text = prose(200 * KIB);

      const { headers, status, sent } = await ask(PULL, acceptEncoding);

      expect(status).toBe(200);
      expect(headers).not.toHaveProperty("content-encoding");
      expect(headers.vary).toBe("accept-encoding");
      expect(JSON.parse(sent.toString())).toMatchObject({
        changes: [{ row: { body: served.text } }],
      });
    },
  );

  it("sends an answer under 1 KiB plain", async () => {
    served.text = prose(KIB / 2);

    const { headers } = await ask(PULL);

    expect(headers).not.toHaveProperty("content-encoding");
  });

  it("sends a document over 8 MiB plain, since compressing it would hold back its first byte", async () => {
    served.file = new File([prose(8 * MIB + 1)], "document", {
      type: "text/plain;charset=utf-8",
    });

    const { headers } = await ask(DOCUMENT);

    expect(headers).not.toHaveProperty("content-encoding");
  });

  it("gives back every byte of a 4 MiB page of text that hardly compresses", async () => {
    served.text = randomBytes(3 * MIB).toString("base64");

    const { headers, sent } = await ask(PULL);

    expect(headers["content-length"]).toBe(String(sent.length));
    expect(JSON.parse(gunzipSync(sent).toString())).toMatchObject({
      changes: [{ row: { body: served.text } }],
    });
  });

  it("compresses a text document and leaves its other headers as they were", async () => {
    served.file = new File([prose(60 * KIB)], "document", {
      type: "text/plain;charset=utf-8",
    });

    const compressed = await ask(DOCUMENT);
    const plain = await ask(DOCUMENT, null);

    expect(compressed.headers).toMatchObject({
      "content-type": "text/plain;charset=utf-8",
      "content-disposition": "attachment",
      "cache-control": "no-store",
      "x-verdikt-document-type": "markdown",
      "content-encoding": "gzip",
    });
    expect(plain.headers).toMatchObject({
      "content-type": "text/plain;charset=utf-8",
      "content-disposition": "attachment",
      "content-length": String(60 * KIB),
    });
    expect(gunzipSync(compressed.sent)).toEqual(plain.sent);
  });

  it.each([
    { what: "an image", asked: DOCUMENT, type: "image/png" },
    { what: "a PDF", asked: DOCUMENT, type: "application/pdf" },
    {
      what: "a conversation chunk, already gzip",
      asked: {
        method: "GET",
        path: `/conversations/copies/content?copy=${ID}&seq=0`,
      },
      type: "application/gzip",
    },
  ])("sends $what byte for byte", async ({ asked, type }) => {
    const bytes = Buffer.alloc(8 * KIB, 7);
    served.file = new File([bytes], "document", { type });

    const { headers, sent } = await ask(asked);

    expect(headers).not.toHaveProperty("content-encoding");
    expect(sent).toEqual(bytes);
  });

  it.each([
    {
      what: "a session token",
      asked: {
        method: "POST",
        path: "/links/accept",
        body: {
          token: "k".repeat(43),
          password: "correct horse battery",
          deviceName: "Mac",
          appVersion: "0.9.0",
        },
      },
    },
    { what: "the devices", asked: { method: "GET", path: "/devices" } },
  ])("never compresses the answer that holds $what", async ({ asked }) => {
    served.text = prose(8 * KIB);

    const { headers, status, sent } = await ask(asked);

    expect(status).toBe(200);
    expect(sent.length).toBeGreaterThan(8 * KIB);
    expect(headers).not.toHaveProperty("content-encoding");
  });

  it("leaves every other procedure plain until someone finds it holds no secret", async () => {
    const compression = new AnswerCompression();
    const compressed: string[] = [];

    for (const procedure of procedurePaths(serverContract)) {
      const { headers } = await compression.apply({
        procedure,
        acceptEncoding: "gzip",
        response: { status: 200, headers: {}, body: { text: prose(8 * KIB) } },
      });
      if (headers["content-encoding"] === "gzip") {
        compressed.push(procedure.join("."));
      }
    }

    expect(compressed.toSorted()).toEqual([
      "costs.pull",
      "documents.list",
      "documents.read",
      "sync.pull",
    ]);
  });

  it("lets go of the connection of a client that leaves midway, and serves the next one", async () => {
    served.text = randomBytes(6 * MIB).toString("base64");

    const left = await open(PULL, "gzip");
    left.destroy();

    await expect
      .poll(
        () =>
          new Promise((resolve) => {
            server.getConnections((_error, count) => {
              resolve(count);
            });
          }),
      )
      .toBe(0);
    await expect(ask(PULL)).resolves.toMatchObject({ status: 200 });
  });
});

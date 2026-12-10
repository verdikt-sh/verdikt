import { createHash, randomUUIDv7 } from "node:crypto";
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { gzipSync } from "node:zlib";

import type { NestExpressApplication } from "@nestjs/platform-express";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import {
  type FakeGcs,
  startFakeGcs,
} from "~/blob-store/test-utils/fake-gcs.container";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  testBlobDir,
  useServerEnvironment,
} from "./server-under-test";
import {
  contentHashOf,
  documentSave,
  numbered,
  taskSave,
} from "./sync-fixtures";

const GOOGLE = "https://storage.googleapis.com";

const BUCKET = "northwind-blobs";

const MISSING_BUCKET = "never-made-blobs";

const TOKEN = "a-token-of-the-service-account";

const PLAN = "# The plan\n\nShip the login fix, then the docs.\n";

interface Running {
  app: NestExpressApplication;
  baseUrl: string;
}

interface Opened extends Running {
  startUp: () => Promise<void>;
  logger: LoggingService;
}

async function openServer(): Promise<Opened> {
  vi.resetModules();
  const { createApp } = await import("~/app.factory");
  const { StartupService } = await import("~/startup/startup.service");
  const { LoggingService: Logging } =
    await import("@repo/core/modules/logging/logging.service");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  return {
    app,
    baseUrl: await app.getUrl(),
    startUp: () => app.get(StartupService).run(),
    logger: app.get(Logging),
  };
}

async function startServer(): Promise<Running> {
  const { app, baseUrl, startUp } = await openServer();
  await startUp();
  return { app, baseUrl };
}

const TOKEN_PATH =
  "/computeMetadata/v1/instance/service-accounts/default/token";

class FakeGoogleMetadata {
  public constructor(private readonly server: Server) {}

  public host(): string {
    const address = this.server.address();
    if (address === null || typeof address === "string") {
      throw new Error("the fake metadata server listens on no port");
    }
    return `127.0.0.1:${String(address.port)}`;
  }

  public async stop(): Promise<void> {
    this.server.closeAllConnections();
    this.server.close();
    await once(this.server, "close");
  }
}

async function startFakeGoogleMetadata(
  token: Record<string, unknown>,
): Promise<FakeGoogleMetadata> {
  const server = createServer((request, response) => {
    response.setHeader("metadata-flavor", "Google");
    if (request.url?.startsWith(TOKEN_PATH) === true) {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(token));
      return;
    }
    response.end("a-project");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return new FakeGoogleMetadata(server);
}

function sendGoogleTo(gcs: FakeGcs): Set<string | null> {
  const authorizations = new Set<string | null>();
  const guarded = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (!url.startsWith(`${GOOGLE}/`)) {
        return guarded(input, init);
      }
      authorizations.add(new Headers(init?.headers).get("authorization"));
      return guarded(url.replace(GOOGLE, gcs.endpoint()), init);
    },
  );
  return authorizations;
}

describe("a server that keeps its blobs in a Google Cloud Storage bucket", () => {
  let container: StartedPostgreSqlContainer;
  let gcs: FakeGcs;
  let metadata: FakeGoogleMetadata;
  let authorizations: Set<string | null>;
  let first: Running;
  let second: Running;
  let owner: ServerClient;
  let alex: Joined;

  beforeAll(async () => {
    [container, gcs, metadata] = await Promise.all([
      startPostgres(),
      startFakeGcs(),
      startFakeGoogleMetadata({
        access_token: TOKEN,
        expires_in: 3600,
        token_type: "Bearer",
      }),
    ]);
    await gcs.createBucket(BUCKET);
    authorizations = sendGoogleTo(gcs);
    useServerEnvironment(container.getConnectionUri(), {
      VERDIKT_BLOB_STORE: "gcs",
      VERDIKT_GCS_BUCKET: BUCKET,
      GCE_METADATA_HOST: metadata.host(),
    });
    first = await startServer();
    second = await startServer();
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    const { sessionToken } = await fixtures.signUpOwner(
      serverClient(first.baseUrl),
    );
    owner = serverClient(first.baseUrl, sessionToken);
    const joined = await join({
      baseUrl: first.baseUrl,
      owner,
      email: "alex.martin@example.com",
    });
    alex = {
      ...joined,
      client: serverClient(second.baseUrl, joined.sessionToken),
    };
  });

  afterAll(async () => {
    await second?.app.close();
    await first?.app.close();
    vi.unstubAllGlobals();
    await metadata?.stop();
    await gcs?.stop();
    await container?.stop();
  });

  it("reads through one instance a document shared through the other", async () => {
    const taskId = randomUUIDv7();
    const id = randomUUIDv7();
    const hash = contentHashOf(PLAN);

    await owner.documents.upload({
      query: { hash },
      body: new File([PLAN], "document", { type: "application/octet-stream" }),
    });
    const pushed = await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(taskId),
        documentSave({ id, taskId, content: PLAN }),
      ]),
    });
    expect(pushed.results.map(({ code }) => code)).toEqual([null, null]);

    const read = await alex.client.documents.read({ id });

    expect(await read.body.text()).toBe(PLAN);
    await expect(gcs.objectsOf(BUCKET)).resolves.toContainEqual(
      expect.stringMatching(`^[^/]+/${hash.slice(0, 2)}/${hash}$`),
    );
    expect(readdirSync(testBlobDir())).toEqual([]);
    expect([...authorizations]).toEqual([`Bearer ${TOKEN}`]);
  });

  it("keeps the chunks of a conversation copy in the same bucket", async () => {
    const copy = randomUUIDv7();
    const bytes = new TextEncoder().encode('{"type":"user"}\n');
    const hash = createHash("sha256").update(bytes).digest("hex");

    await owner.conversations.appendChunk({
      query: {
        copy,
        conversation: randomUUIDv7(),
        session: randomUUIDv7(),
        task: randomUUIDv7(),
        seq: 0,
        start: 0,
        hash,
      },
      body: new File([gzipSync(bytes)], "chunk.gz", {
        type: "application/gzip",
      }),
    });

    await expect(gcs.objectsOf(BUCKET)).resolves.toContainEqual(
      expect.stringMatching(`^conversations/[^/]+/${copy}/0_${hash}$`),
    );
    expect(readdirSync(testBlobDir())).toEqual([]);
  });

  it("never becomes ready and logs Google's error, when the bucket does not exist", async () => {
    useServerEnvironment(container.getConnectionUri(), {
      VERDIKT_GCS_BUCKET: MISSING_BUCKET,
    });
    const { app, baseUrl, startUp, logger } = await openServer();
    onTestFinished(() => app.close());
    const logged = vi.spyOn(logger, "error");
    const error = `the blob store cannot write to the bucket ${MISSING_BUCKET}: 404 Not Found`;

    await expect(startUp()).rejects.toThrow(error);

    expect(logged).toHaveBeenCalledWith("server startup failed", {
      err: new Error(error),
    });
    const ready = await fetch(`${baseUrl}/ready`);
    expect(ready.status).toBe(503);
  });
});

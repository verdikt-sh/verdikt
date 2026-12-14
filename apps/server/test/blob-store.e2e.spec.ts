import { createHash, randomUUIDv7 } from "node:crypto";
import { readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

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
  type FakeGoogleMetadata,
  sendGoogleTo,
  startFakeGoogleMetadata,
} from "./google-cloud-fakes";
import { openServer, type Running, startServer } from "./in-process-server";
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

const BUCKET = "northwind-blobs";

const MISSING_BUCKET = "never-made-blobs";

const TOKEN = "a-token-of-the-service-account";

const PLAN = "# The plan\n\nShip the login fix, then the docs.\n";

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

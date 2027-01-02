import { createHash, randomUUIDv7 } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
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
} from "vitest";

import {
  type LocalS3,
  startLocalS3,
} from "~/blob-store/test-utils/local-s3.container";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  assertBuilt,
  BuiltServer,
  type CliRun,
  freePort,
  runCli,
} from "./built-server";
import { type ServerClient, serverClient } from "./server-under-test";
import {
  contentHashOf,
  documentSave,
  numbered,
  taskSave,
  uploadDocument,
} from "./sync-fixtures";

const BUCKET = "northwind-blobs";

const PLAN = "# The plan\n\nShip the login fix, then the docs.\n";

const CHUNK = new TextEncoder().encode('{"type":"user"}\n');

const isSharedByMembers = (key: string): boolean =>
  !key.startsWith("restore-marks/");

describe("a built server that keeps its blobs in an S3-compatible bucket", () => {
  let container: StartedPostgreSqlContainer;
  let s3: LocalS3;
  let folder: string;
  let first: BuiltServer;
  let second: BuiltServer;
  let owner: ServerClient;
  let alex: Joined;

  async function serverOn(name: string): Promise<BuiltServer> {
    return new BuiltServer({
      databaseUrl: container.getConnectionUri(),
      port: await freePort(),
      logLevel: "info",
      environment: {
        NODE_ENV: "test",
        VERDIKT_BLOB_STORE: "s3",
        VERDIKT_BLOB_DIR: joinPath(folder, "unused"),
        ...s3.settingsFor(name),
      },
    });
  }

  function copy(from: string, to: string): Promise<CliRun> {
    return runCli({
      databaseUrl: container.getConnectionUri(),
      args: ["copy-blobs", "--from", from, "--to", to],
      environment: {
        VERDIKT_BLOB_STORE: "disk",
        ...s3.settingsFor(BUCKET),
      },
    });
  }

  beforeAll(async () => {
    assertBuilt();
    folder = await mkdtemp(joinPath(tmpdir(), "verdikt-s3-blobs-"));
    [container, s3] = await Promise.all([startPostgres(), startLocalS3()]);
    await s3.createBucket(BUCKET);
    first = await serverOn(BUCKET);
    await first.firstAnswer("/ready");
    second = await serverOn(BUCKET);
    await second.firstAnswer("/ready");
    const { sessionToken } = await new AccountsFixtures(
      container.getConnectionUri(),
    ).signUpOwner(serverClient(first.baseUrl));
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
    await second?.stop();
    await first?.stop();
    await s3?.stop();
    await container?.stop();
    await rm(folder, { recursive: true, force: true });
  });

  it("reads through one instance what was shared through the other, and keeps it all in the bucket", async () => {
    const taskId = randomUUIDv7();
    const id = randomUUIDv7();
    const copyId = randomUUIDv7();
    const planHash = contentHashOf(PLAN);
    const chunkHash = createHash("sha256").update(CHUNK).digest("hex");

    await uploadDocument(owner, PLAN);
    const pushed = await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(taskId),
        documentSave({ id, taskId, content: PLAN }),
      ]),
    });
    await owner.conversations.appendChunk({
      query: {
        copy: copyId,
        conversation: randomUUIDv7(),
        session: randomUUIDv7(),
        task: taskId,
        seq: 0,
        start: 0,
        hash: chunkHash,
      },
      body: new File([gzipSync(CHUNK)], "chunk.gz", {
        type: "application/gzip",
      }),
    });

    expect(pushed.results.map(({ code }) => code)).toEqual([null, null]);
    const read = await alex.client.documents.read({ id });
    expect(await read.body.text()).toBe(PLAN);
    const keys = (await s3.objectsOf(BUCKET)).filter(isSharedByMembers);
    expect(keys).toHaveLength(2);
    expect(keys).toEqual(
      expect.arrayContaining([
        expect.stringMatching(`^[^/]+/${planHash.slice(0, 2)}/${planHash}$`),
        expect.stringMatching(`^conversations/[^/]+/${copyId}/0_${chunkHash}$`),
      ]),
    );
    expect(existsSync(joinPath(folder, "unused"))).toBe(false);
  });

  it("copies the bucket to a folder and that folder to another bucket, while the server is set to its disk", async () => {
    const keys = await s3.objectsOf(BUCKET);
    await s3.createBucket("moved-blobs");
    const onDisk = joinPath(folder, "copied");
    const counts = `${String(keys.length)} blobs: ${String(keys.length)} copied, 0 skipped, 0 failed.\n`;

    const toDisk = await copy(`s3:${BUCKET}`, `disk:${onDisk}`);
    const toBucket = await copy(`disk:${onDisk}`, "s3:moved-blobs");

    expect(toDisk).toEqual({ code: 0, stdout: counts, stderr: "" });
    expect(toBucket).toEqual({ code: 0, stdout: counts, stderr: "" });
    expect(keys.filter(isSharedByMembers)).toHaveLength(2);
    expect(await s3.objectsOf("moved-blobs")).toEqual(keys);
    for (const key of keys) {
      const bytes = Buffer.from(await s3.read(BUCKET, key));
      expect(await readFile(joinPath(onDisk, key))).toEqual(bytes);
      expect(Buffer.from(await s3.read("moved-blobs", key))).toEqual(bytes);
    }
  });

  it("stops with exit code 1 on a bucket that does not exist, and says what to check", async () => {
    const lost = await serverOn("never-made-blobs");
    onTestFinished(() => lost.stop());

    await expect(lost.exit).resolves.toBe(1);

    expect(lost.output()).toContain(
      "the blob store cannot write to the bucket never-made-blobs: 404 NoSuchBucket. Check the bucket's name and the endpoint",
    );
    expect(lost.output()).not.toContain("server ready");
    expect(lost.output()).not.toContain(
      s3.settingsFor(BUCKET).VERDIKT_S3_SECRET_ACCESS_KEY,
    );
  });
});

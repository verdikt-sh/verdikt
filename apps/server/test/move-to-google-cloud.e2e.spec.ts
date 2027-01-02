import { createHash, randomUUIDv7 } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { BlobStores } from "~/blob-store/blob-stores";
import { CopyBlobsCli } from "~/blob-store/copy-blobs-cli";
import { readingFrom } from "~/blob-store/define-blob-store";
import {
  type FakeGcs,
  startFakeGcs,
} from "~/blob-store/test-utils/fake-gcs.container";

import { AccountsFixtures } from "./accounts-fixtures";
import {
  type FakeGoogleMetadata,
  sendGoogleTo,
  startFakeGoogleMetadata,
} from "./google-cloud-fakes";
import { type Running, startServer } from "./in-process-server";
import {
  databaseUrlFor,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import {
  contentHashOf,
  documentSave,
  numbered,
  taskSave,
} from "./sync-fixtures";

const BUCKET = "northwind-blobs";

const DUMP = "/tmp/verdikt.sql";

const IMPORTER = "verdikt_importer";

const MOVED = "verdikt";

const PLAN = "# The plan\n\nShip the login fix, then the docs.\n";

async function exec(
  container: StartedPostgreSqlContainer,
  command: string[],
): Promise<string> {
  const { exitCode, output } = await container.exec(command);
  if (exitCode !== 0) {
    throw new Error(`${command.join(" ")} failed:\n${output}`);
  }
  return output;
}

function login(container: StartedPostgreSqlContainer): string[] {
  return ["--username", container.getUsername()];
}

async function moveDatabase({
  from,
  to,
}: {
  from: StartedPostgreSqlContainer;
  to: StartedPostgreSqlContainer;
}): Promise<void> {
  await exec(from, [
    "sh",
    "-c",
    `pg_dump --username=${from.getUsername()} --no-owner --no-acl ${from.getDatabase()} | grep -vE '^\\\\(un)?restrict ' > ${DUMP}`,
  ]);
  const dump = await exec(from, ["base64", DUMP]);
  await to.copyContentToContainer([
    { content: Buffer.from(dump, "base64"), target: DUMP },
  ]);
  for (const command of [
    `CREATE ROLE ${IMPORTER} LOGIN NOSUPERUSER`,
    `CREATE DATABASE ${MOVED} OWNER ${IMPORTER} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`,
  ]) {
    await exec(to, [
      "psql",
      ...login(to),
      "--dbname=postgres",
      `--command=${command}`,
    ]);
  }
  await exec(to, [
    "psql",
    `--username=${IMPORTER}`,
    "--set=ON_ERROR_STOP=1",
    `--dbname=${MOVED}`,
    `--file=${DUMP}`,
  ]);
}

describe("a server moved from a computer to Google Cloud", () => {
  let computer: StartedPostgreSqlContainer;
  let cloudSql: StartedPostgreSqlContainer;
  let gcs: FakeGcs;
  let metadata: FakeGoogleMetadata;
  let blobDir: string;
  let moved: Running;
  let sessionToken: string;
  const documentId = randomUUIDv7();
  const copyId = randomUUIDv7();
  let copied = { code: 0, out: "", err: "" };

  beforeAll(async () => {
    [computer, cloudSql, gcs, metadata] = await Promise.all([
      startPostgres(),
      startPostgres(),
      startFakeGcs(),
      startFakeGoogleMetadata({
        access_token: "a-token",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    ]);
    blobDir = await mkdtemp(join(tmpdir(), "verdikt-moved-blobs-"));

    useServerEnvironment(computer.getConnectionUri(), {
      VERDIKT_BLOB_DIR: blobDir,
    });
    const before = await startServer();
    ({ sessionToken } = await new AccountsFixtures(
      computer.getConnectionUri(),
    ).signUpOwner(serverClient(before.baseUrl)));
    const owner = serverClient(before.baseUrl, sessionToken);
    const taskId = randomUUIDv7();
    await owner.documents.upload({
      query: { hash: contentHashOf(PLAN) },
      body: new File([PLAN], "document", { type: "application/octet-stream" }),
    });
    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(taskId),
        documentSave({ id: documentId, taskId, content: PLAN }),
      ]),
    });
    const chunk = new TextEncoder().encode('{"type":"user"}\n');
    await owner.conversations.appendChunk({
      query: {
        copy: copyId,
        conversation: randomUUIDv7(),
        session: randomUUIDv7(),
        task: taskId,
        seq: 0,
        start: 0,
        hash: createHash("sha256").update(chunk).digest("hex"),
      },
      body: new File([gzipSync(chunk)], "chunk.gz", {
        type: "application/gzip",
      }),
    });
    await before.app.close();

    await moveDatabase({ from: computer, to: cloudSql });
    await gcs.createBucket(BUCKET);
    sendGoogleTo(gcs);
    vi.stubEnv("GCE_METADATA_HOST", metadata.host());
    const stores = new BlobStores(readingFrom(process.env));
    await new CopyBlobsCli({
      open: async (address) => stores.at(address).open(),
      out: (text) => {
        copied.out += text;
      },
      err: (text) => {
        copied.err += text;
      },
    })
      .run(["--from", `disk:${blobDir}`, "--to", `gcs:${BUCKET}`])
      .then((code) => {
        copied = { ...copied, code };
      });

    useServerEnvironment(databaseUrlFor(cloudSql.getConnectionUri(), MOVED), {
      VERDIKT_BLOB_DIR: join(blobDir, "unused"),
      VERDIKT_BLOB_STORE: "gcs",
      VERDIKT_GCS_BUCKET: BUCKET,
    });
    moved = await startServer();
  });

  afterAll(async () => {
    await moved?.app.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await metadata?.stop();
    await Promise.all([gcs?.stop(), computer?.stop(), cloudSql?.stop()]);
    await rm(blobDir, { recursive: true, force: true });
    delete process.env.VERDIKT_BLOB_STORE;
    delete process.env.VERDIKT_GCS_BUCKET;
  });

  it("copies the document, the conversation chunk and the restore mark to the bucket", () => {
    expect(copied).toEqual({
      code: 0,
      out: "3 blobs: 3 copied, 0 skipped, 0 failed.\n",
      err: "",
    });
  });

  it("serves the document to the same member, signed in as before", async () => {
    const owner = serverClient(moved.baseUrl, sessionToken);

    const read = await owner.documents.read({ id: documentId });

    expect(await read.body.text()).toBe(PLAN);
  });
});

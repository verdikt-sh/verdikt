import { once } from "node:events";
import { createServer } from "node:net";

import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { assertBuilt, BuiltServer } from "./built-server";

const BUCKET = "northwind-blobs";

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  probe.close();
  await once(probe, "close");
  return (address as { port: number }).port;
}

describe("a built server that keeps its blobs in a bucket and has no key file where it was told", () => {
  let container: StartedPostgreSqlContainer;
  let server: BuiltServer;

  beforeAll(async () => {
    assertBuilt();
    container = await startPostgres();
    server = new BuiltServer({
      databaseUrl: container.getConnectionUri(),
      port: await freePort(),
      logLevel: "info",
      environment: {
        VERDIKT_BLOB_STORE: "gcs",
        VERDIKT_GCS_BUCKET: BUCKET,
        GOOGLE_APPLICATION_CREDENTIALS: "/nowhere/key.json",
      },
    });
  });

  afterAll(async () => {
    await server?.stop();
    await container?.stop();
  });

  it("stops with exit code 1 and says why, without ever becoming ready", async () => {
    await expect(server.exit).resolves.toBe(1);

    expect(server.output()).toContain(
      `the blob store cannot write to the bucket ${BUCKET}`,
    );
    expect(server.output()).toContain("/nowhere/key.json does not exist");
    expect(server.output()).not.toContain("server ready");
  });
});

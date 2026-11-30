import { createServer } from "node:net";

import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { BuiltServer, assertBuilt } from "./built-server";
import { databaseUrlFor } from "./server-under-test";

const RUNS = 5;
const BUDGET_MS = Number(process.env.VERDIKT_SERVER_BOOT_BUDGET_MS ?? 2000);

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port =
        typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

describe("the built server", () => {
  let container: StartedPostgreSqlContainer;
  let admin: Client;

  beforeAll(async () => {
    assertBuilt();
    container = await startPostgres();
    admin = new Client({ connectionString: container.getConnectionUri() });
    await admin.connect();
  });

  afterAll(async () => {
    await admin?.end();
    await container?.stop();
  });

  async function emptyDatabase(name: string): Promise<string> {
    await admin.query(`create database ${name}`);
    return databaseUrlFor(container.getConnectionUri(), name);
  }

  it(`answers its first request within ${BUDGET_MS} ms of a cold start on an empty database`, async () => {
    const samples: number[] = [];
    for (let run = 0; run < RUNS; run += 1) {
      const server = new BuiltServer({
        databaseUrl: await emptyDatabase(`boot_${run}`),
        port: await freePort(),
      });
      try {
        samples.push(await server.firstAnswer());
      } finally {
        await server.stop();
      }
    }

    const medianMs = median(samples);
    console.log(
      `server cold start to first /health answer: median ${medianMs.toFixed(0)} ms over ${RUNS} runs (${samples.map((sample) => sample.toFixed(0)).join(", ")}), budget ${BUDGET_MS} ms`,
    );
    recordPerfFigure({
      name: `Server: cold start to its first /health answer (median of ${String(RUNS)})`,
      value: medianMs,
      budget: BUDGET_MS,
    });
    expect(medianMs).toBeLessThan(BUDGET_MS);
  });

  it("exits with code 1 when its migrations cannot run, so the compose restarts it", async () => {
    const url = await emptyDatabase("from_the_future");
    const future = new Client({ connectionString: url });
    await future.connect();
    await future.query(
      "create table kysely_migration (name varchar(255) primary key, timestamp varchar(255) not null)",
    );
    await future.query(
      "insert into kysely_migration (name, timestamp) values ('9999-from-a-newer-server', now()::text)",
    );
    await future.end();

    const server = new BuiltServer({
      databaseUrl: url,
      port: await freePort(),
    });
    const code = await server.exit;

    expect(code).toBe(1);
    expect(server.output()).toMatch(/server startup failed/);
    expect(server.output()).toMatch(/newer version of Verdikt/);
  });
});

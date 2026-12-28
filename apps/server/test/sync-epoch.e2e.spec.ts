import { randomUUIDv7 } from "node:crypto";

import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { Pulled, SyncEpoch } from "@repo/server-contract/sync.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import { openServer, type Running, startServer } from "./in-process-server";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import { numbered, taskSave } from "./sync-fixtures";

const DUMP = "/tmp/sync-epoch.sql";

const CLIENT = randomUUIDv7();

interface EpochRow {
  id: string;
  ordinal: number;
  started_seq: string;
}

async function writeTask(client: ServerClient): Promise<number> {
  const pushed = await client.sync.push({
    clientId: randomUUIDv7(),
    mutations: numbered([taskSave()]),
  });
  return pushed.reached;
}

describe("the epochs that tell an app its server went back in time", () => {
  let container: StartedPostgreSqlContainer;
  let running: Running;
  let ownerToken: string;
  let owner: ServerClient;
  let alex: Joined;
  let mutations = 0;

  function serve(next: Running): void {
    running = next;
    owner = serverClient(next.baseUrl, ownerToken);
  }

  async function run(command: string[]): Promise<void> {
    const { exitCode, output } = await container.exec(command);
    if (exitCode !== 0) {
      throw new Error(`${command.join(" ")} failed:\n${output}`);
    }
  }

  async function query<Row extends object>(
    statement: string,
    database = container.getDatabase(),
  ): Promise<Row[]> {
    const uri = new URL(container.getConnectionUri());
    uri.pathname = `/${database}`;
    const client = new Client({ connectionString: uri.href });
    await client.connect();
    try {
      return (await client.query<Row>(statement)).rows;
    } finally {
      await client.end();
    }
  }

  function epochs(): Promise<EpochRow[]> {
    return query<EpochRow>(
      "select id, ordinal, started_seq from sync_epoch order by ordinal",
    );
  }

  async function restart(
    whileStopped: () => Promise<void> = () => Promise.resolve(),
  ): Promise<void> {
    await running.app.close();
    await whileStopped();
    serve(await startServer());
  }

  async function backUp(): Promise<void> {
    await run([
      "pg_dump",
      `--username=${container.getUsername()}`,
      `--file=${DUMP}`,
      container.getDatabase(),
    ]);
  }

  async function restore(): Promise<void> {
    const database = container.getDatabase();
    await query(`drop database "${database}" with (force)`, "postgres");
    await query(`create database "${database}"`, "postgres");
    await run([
      "psql",
      "--quiet",
      "--set=ON_ERROR_STOP=1",
      `--username=${container.getUsername()}`,
      `--dbname=${database}`,
      `--file=${DUMP}`,
    ]);
  }

  async function writeAsTheDevice(): Promise<void> {
    mutations += 1;
    await owner.sync.push({
      clientId: CLIENT,
      mutations: [{ ...taskSave(), id: mutations }],
    });
  }

  async function historyFor(
    epoch: SyncEpoch | null,
    client: ServerClient = owner,
  ): Promise<NonNullable<Pulled["history"]>> {
    const { history } = await client.sync.pull({
      after: 0,
      limit: 1,
      seen: { clientId: CLIENT, epoch },
    });
    if (history === null) {
      throw new Error("the server told no history");
    }
    return history;
  }

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri(), {
      LOG_LEVEL: "fatal",
    });
    running = await startServer();
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    ({ sessionToken: ownerToken } = await fixtures.signUpOwner(
      serverClient(running.baseUrl),
    ));
    owner = serverClient(running.baseUrl, ownerToken);
    alex = await join({
      baseUrl: running.baseUrl,
      owner,
      email: "alex.martin@example.com",
    });
  });

  afterAll(async () => {
    await running?.app.close();
    await container?.stop();
  });

  it("opens one epoch on the first start of a server", async () => {
    expect(await epochs()).toMatchObject([{ ordinal: 1, started_seq: "0" }]);
  });

  it("tells nothing to an app that does not say what it saw", async () => {
    await expect(owner.sync.pull({ after: 0 })).resolves.toMatchObject({
      history: null,
    });
  });

  it("tells an app that saw no epoch the current one, and that nothing was taken back", async () => {
    await writeAsTheDevice();
    const [current] = await epochs();
    const { reached } = await owner.sync.pull({ after: 0 });

    expect(await historyFor(null)).toEqual({
      epoch: { id: current?.id, seq: reached },
      follows: true,
      lastMutationId: 1,
    });
  });

  it("tells a member nothing of another member's client", async () => {
    expect(await historyFor(null, alex.client)).toMatchObject({
      lastMutationId: 0,
    });
  });

  it("follows what an app saw through a plain restart, even once others wrote more", async () => {
    const { epoch } = await historyFor(null);

    await restart();
    await writeTask(owner);

    const history = await historyFor(epoch);
    expect(history.follows).toBe(true);
    expect(history.epoch.id).not.toBe(epoch.id);
    expect(await epochs()).toHaveLength(2);
  });

  it("does not follow an epoch it never opened", async () => {
    const { epoch } = await historyFor(null);

    expect(await historyFor({ ...epoch, id: randomUUIDv7() })).toMatchObject({
      follows: false,
    });
  });

  it("opens the epoch before it takes the first write, so a write cannot hide a restore", async () => {
    await running.app.close();
    const opened = await openServer();
    serve(opened);
    const startup = opened.startUp();
    let reached: number | null = null;
    while (reached === null) {
      reached = await writeTask(owner).catch(() => null);
    }
    await startup;

    const latest = (await epochs()).at(-1);
    expect(Number(latest?.started_seq)).toBeLessThan(reached);
  });

  it("keeps following with a second instance started on the same database", async () => {
    const { epoch } = await historyFor(null);
    const second = await startServer();
    try {
      await writeTask(serverClient(second.baseUrl, ownerToken));

      expect(await historyFor(epoch)).toMatchObject({ follows: true });
      const elsewhere = await historyFor(
        epoch,
        serverClient(second.baseUrl, ownerToken),
      );
      expect(elsewhere.follows).toBe(true);
    } finally {
      await second.app.close();
    }
  });

  it("no longer follows once restored under what the app saw, even after others wrote past it", async () => {
    await writeAsTheDevice();
    const atBackup = await historyFor(null);
    await backUp();
    await writeAsTheDevice();
    const { epoch } = await historyFor(null);

    await restart(restore);
    for (let written = 0; written < 3; written += 1) {
      await writeTask(owner);
    }

    const history = await historyFor(epoch);
    expect(history.epoch.seq).toBeGreaterThan(epoch.seq);
    expect(history).toMatchObject({
      follows: false,
      lastMutationId: atBackup.lastMutationId,
    });
    expect(await historyFor(atBackup.epoch)).toMatchObject({ follows: true });
    expect(await historyFor(history.epoch)).toMatchObject({ follows: true });
  });

  it("follows once restored from a backup older than its last starts, when nothing was written in between", async () => {
    await writeTask(owner);
    await backUp();
    await restart();
    await restart();
    const { epoch } = await historyFor(null);

    await restart(restore);
    await writeTask(owner);

    expect(await historyFor(epoch)).toMatchObject({ follows: true });
  });
});

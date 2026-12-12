import { randomUUIDv7 } from "node:crypto";

import { EventBus } from "@nestjs/cqrs";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import {
  POKE_CLOSE_CODES,
  POKE_MAX_PAYLOAD_BYTES,
} from "@repo/server-contract/sync-poke";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type PokeClient,
  openPokeClient,
  pokeRefusal,
  until,
} from "./poke-client";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import {
  SyncFixtures,
  type UnnumberedMutation,
  numbered,
  taskSave,
} from "./sync-fixtures";

const PING_INTERVAL_MS = 100;

const ABNORMAL_CLOSURE = 1006;

const MESSAGE_TOO_BIG = 1009;

async function startServer(): Promise<{
  app: NestExpressApplication;
  baseUrl: string;
}> {
  vi.resetModules();
  const { createApp } = await import("~/app.factory");
  const { StartupService } = await import("~/startup/startup.service");
  const app = await createApp({ pokePingIntervalMs: PING_INTERVAL_MS });
  await app.listen(0, "127.0.0.1");
  await app.get(StartupService).run();
  return { app, baseUrl: await app.getUrl() };
}

async function push(
  client: ServerClient,
  mutations: UnnumberedMutation[],
): Promise<number> {
  const pushed = await client.sync.push({
    clientId: randomUUIDv7(),
    mutations: numbered(mutations),
  });
  return pushed.reached;
}

describe("the poke socket that tells an app the organization moved", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let sync: SyncFixtures;
  let ownerToken: string;
  let owner: ServerClient;
  let alex: Joined;
  let closed = false;
  const opened: PokeClient[] = [];

  async function open(
    connection: Parameters<typeof openPokeClient>[1],
  ): Promise<PokeClient> {
    const client = await openPokeClient(baseUrl, connection);
    opened.push(client);
    return client;
  }

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    sync = new SyncFixtures(fixtures, container.getConnectionUri());
    ({ sessionToken: ownerToken } = await fixtures.signUpOwner(
      serverClient(baseUrl),
    ));
    owner = serverClient(baseUrl, ownerToken);
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
  });

  afterAll(async () => {
    for (const client of opened) {
      client.close();
    }
    if (!closed) {
      await app?.close();
    }
    await container?.stop();
  });

  it("sends the organization's reached number as soon as the socket opens", async () => {
    await push(alex.client, [taskSave(randomUUIDv7())]);
    const reached = await sync.reached();

    const socket = await open({ token: ownerToken });

    await socket.poked(reached);
    expect(socket.seqs).toEqual([reached]);
  });

  it("pokes with the number another member's push reached, every socket of the organization", async () => {
    const [first, second] = [
      await open({ token: ownerToken }),
      await open({ token: alex.sessionToken }),
    ];
    await first.poked(await sync.reached());

    const reached = await push(alex.client, [
      taskSave(randomUUIDv7()),
      taskSave(randomUUIDv7()),
    ]);

    await first.poked(reached);
    await second.poked(reached);
    expect(first.seqs.at(-1)).toBe(reached);
  });

  it("notifies nothing for a batch refused whole", async () => {
    const listener = new Client({
      connectionString: container.getConnectionUri(),
    });
    const notified: string[] = [];
    listener.on("notification", (notification) => {
      notified.push(notification.payload ?? "");
    });
    await listener.connect();
    try {
      await listener.query("listen verdikt_sync");

      await push(alex.client, [{ name: "task.delete", args: {} }]);
      const reached = await push(alex.client, [taskSave(randomUUIDv7())]);

      await until(() => notified.length > 0, "a notification");
      expect(notified.map((payload) => JSON.parse(payload))).toEqual([
        { organizationId: expect.any(String), seq: reached },
      ]);
    } finally {
      await listener.end();
    }
  });

  it("pokes when only the storage of the organization moved", async () => {
    const socket = await open({ token: alex.sessionToken });
    const before = await sync.reached();
    await socket.poked(before);

    const { AccountsService } = await import("~/accounts/accounts.service");
    const { StorageAlertChangedEvent } =
      await import("~/storage/domain/storage-alert/storage-alert-changed.event");
    app
      .get(EventBus)
      .publish(
        new StorageAlertChangedEvent(app.get(AccountsService).organizationId()),
      );

    await socket.poked(before + 1);
    await expect(
      alex.client.sync.pull({ after: before }),
    ).resolves.toMatchObject({
      changes: [],
      cursor: before + 1,
      storage: before + 1,
    });

    const { StorageChangedEvent } =
      await import("~/storage/domain/storage-changed.event");
    app
      .get(EventBus)
      .publish(
        new StorageChangedEvent(app.get(AccountsService).organizationId()),
      );

    await socket.poked(before + 2);
  });

  it("refuses, before the upgrade, a socket without a session, with an unknown one, or on a version it does not serve", async () => {
    await expect(pokeRefusal(baseUrl)).resolves.toMatchObject({
      status: 401,
    });
    await expect(
      pokeRefusal(baseUrl, { token: "no-such-session" }),
    ).resolves.toMatchObject({ status: 401 });
    await expect(
      pokeRefusal(baseUrl, { token: ownerToken, path: "/sync/poke/v2" }),
    ).resolves.toMatchObject({ status: 400 });
  });

  it("answers 426 to a request on the poke path that a proxy stripped of its upgrade", async () => {
    const response = await fetch(`${baseUrl}/api/v1/sync/poke/v1`, {
      headers: { authorization: `Bearer ${ownerToken}` },
    });

    expect(response.status).toBe(426);
    expect(response.headers.get("upgrade")).toBe("websocket");
  });

  it("ignores what an app sends, and closes a socket that sends more than it accepts", async () => {
    const chatty = await open({ token: ownerToken });
    const oversized = await open({ token: ownerToken });
    await chatty.poked(await sync.reached());

    chatty.socket.send("hello");
    oversized.socket.send("x".repeat(POKE_MAX_PAYLOAD_BYTES + 1));
    const reached = await push(alex.client, [taskSave(randomUUIDv7())]);

    await chatty.poked(reached);
    await expect(oversized.closed()).resolves.toBe(MESSAGE_TOO_BIG);
    expect(chatty.closedWith).toBeNull();
  });

  it("closes the socket of a signed-out device at the next ping round", async () => {
    const sam = await join({
      baseUrl,
      owner,
      email: "sam.okafor@example.com",
    });
    const socket = await open({ token: sam.sessionToken });
    const { devices } = await sam.client.devices.list();
    const current = devices.find((device) => device.current);

    await sam.client.devices.signOut({ deviceId: current?.id ?? "" });

    await expect(socket.closed()).resolves.toBe(POKE_CLOSE_CODES.SIGNED_OUT);
  });

  it("terminates a socket that stops answering its pings", async () => {
    const socket = await open({ token: ownerToken, autoPong: false });

    await expect(socket.closed()).resolves.toBe(ABNORMAL_CLOSURE);
  });

  it("closes with sockets still open, and leaves no listening connection behind", async () => {
    const socket = await open({ token: ownerToken });
    await socket.poked(await sync.reached());

    await app.close();
    closed = true;

    await expect(socket.closed()).resolves.toBe(ABNORMAL_CLOSURE);
    const probe = new Client({
      connectionString: container.getConnectionUri(),
    });
    await probe.connect();
    try {
      let listening = -1;
      const deadline = Date.now() + 10_000;
      while (listening !== 0 && Date.now() < deadline) {
        const { rows } = await probe.query<{ count: string }>(
          "select count(*) from pg_stat_activity where query = 'listen verdikt_sync'",
        );
        listening = Number(rows[0]?.count);
      }
      expect(listening).toBe(0);
    } finally {
      await probe.end();
    }
  });
});

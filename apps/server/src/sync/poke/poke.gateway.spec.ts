import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  POKE_CLOSE_CODES,
  pokeFrameSchema,
} from "@repo/server-contract/sync-poke";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

import type { Viewer, ViewerResolver } from "~/access/viewer";
import { rawStatus } from "~/libs/http/raw-status";
import { InMemoryChangeFeedAdapter } from "~/sync/adapters/change-feed/in-memory-change-feed.adapter";
import {
  POKE_ROUTE,
  type PokeAccounts,
  PokeGateway,
  type PokeNumbers,
  pokeSpacingMs,
} from "~/sync/poke/poke.gateway";

const ORGANIZATION = "organization-a";

const PING_INTERVAL_MS = 30_000;

const WAIT_MS = 5000;

const realSetTimeout = setTimeout;

function viewerOf(sessionId: string): Viewer {
  return { memberId: "member-1", role: "member", sessionId, permissions: [] };
}

class FakeViewers implements ViewerResolver {
  public failing = false;

  public resolveViewer(headers: Headers): Promise<Viewer | null> {
    if (this.failing) {
      return Promise.reject(new Error("the session store is down"));
    }
    const token = headers.get("authorization")?.replace(/^Bearer /u, "");
    return Promise.resolve(
      token === undefined || token === "unknown" ? null : viewerOf(token),
    );
  }
}

class FakeAccounts implements PokeAccounts {
  public readonly signedIn = new Set<string>();

  public failing = false;

  public reads = 0;

  public held: (() => void) | null = null;

  public organizationId(): string {
    return ORGANIZATION;
  }

  public async signedInDevices(deviceIds: string[]): Promise<Set<string>> {
    this.reads += 1;
    if (this.held !== null) {
      await new Promise<void>((resolve) => {
        this.held = resolve;
      });
    }
    if (this.failing) {
      return Promise.reject(new Error("the sessions cannot be read"));
    }
    return Promise.resolve(
      new Set(deviceIds.filter((id) => this.signedIn.has(id))),
    );
  }
}

class FakeNumbers implements PokeNumbers {
  public reachedSeq = 0;

  public failing = false;

  public reached(): Promise<number> {
    return this.failing
      ? Promise.reject(new Error("the counter cannot be read"))
      : Promise.resolve(this.reachedSeq);
  }
}

function pingRound(): void {
  vi.advanceTimersByTime(PING_INTERVAL_MS);
}

function spacingPasses(): void {
  vi.advanceTimersByTime(pokeSpacingMs(1));
}

async function until(found: () => boolean): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!found()) {
    if (Date.now() > deadline) {
      throw new Error("the condition never held");
    }
    await new Promise((resolve) => realSetTimeout(resolve, 5));
  }
}

class Client {
  public readonly seqs: number[] = [];

  public closedWith: number | null = null;

  public constructor(public readonly socket: WebSocket) {
    socket.on("message", (data: Buffer) => {
      this.seqs.push(pokeFrameSchema.parse(JSON.parse(String(data))).seq);
    });
    socket.on("close", (code) => {
      this.closedWith = code;
    });
  }

  public async closed(): Promise<number> {
    await until(() => this.closedWith !== null);
    return this.closedWith ?? 0;
  }
}

describe("pokeSpacingMs", () => {
  it.each([
    [0, 100],
    [10, 100],
    [20, 100],
    [100, 500],
    [200, 1000],
    [5000, 1000],
  ])("leaves time for the pulls of %i sockets: %i ms", (sockets, ms) => {
    expect(pokeSpacingMs(sockets)).toBe(ms);
  });
});

describe("PokeGateway", () => {
  let server: Server;
  let url: string;
  let feed: InMemoryChangeFeedAdapter;
  let viewers: FakeViewers;
  let accounts: FakeAccounts;
  let numbers: FakeNumbers;
  let logger: FakeLoggerAdapter;
  let gateway: PokeGateway;

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"],
    });
    feed = new InMemoryChangeFeedAdapter();
    viewers = new FakeViewers();
    accounts = new FakeAccounts();
    numbers = new FakeNumbers();
    logger = new FakeLoggerAdapter();
    gateway = new PokeGateway(
      feed,
      numbers,
      accounts,
      viewers,
      new LoggingService(logger),
    );
    server = createServer();
    gateway.attach({ server, pingIntervalMs: PING_INTERVAL_MS });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await feed.start();
  });

  afterEach(async () => {
    gateway.close();
    await new Promise((resolve) => {
      server.close(resolve);
    });
    vi.useRealTimers();
  });

  function status(
    path: string,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; retryAfter: string | null }> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`${url}${path}`, { headers });
      socket.on("unexpected-response", (_request, response) => {
        resolve({
          status: response.statusCode ?? 0,
          retryAfter: response.headers["retry-after"] ?? null,
        });
        response.resume();
      });
      socket.on("open", () => {
        reject(new Error("the socket opened"));
      });
      socket.on("error", () => null);
    });
  }

  function upgradeStatus(target: string): Promise<number> {
    return rawStatus({
      port: (server.address() as AddressInfo).port,
      head: [
        `GET ${target} HTTP/1.1`,
        "host: 127.0.0.1",
        "connection: Upgrade",
        "upgrade: websocket",
        "sec-websocket-version: 13",
        "sec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==",
      ],
      waitMs: WAIT_MS,
    });
  }

  async function connect(
    deviceId: string,
    options: { autoPong?: boolean } = {},
  ): Promise<Client> {
    accounts.signedIn.add(deviceId);
    const socket = new WebSocket(`${url}${POKE_ROUTE}`, {
      headers: { authorization: `Bearer ${deviceId}` },
      autoPong: options.autoPong ?? true,
    });
    const client = new Client(socket);
    await new Promise((resolve, reject) => {
      socket.on("open", resolve);
      socket.on("error", reject);
    });
    return client;
  }

  describe("before it opens", () => {
    it("asks to come back later, before the upgrade", async () => {
      await expect(
        status(POKE_ROUTE, { authorization: "Bearer device-1" }),
      ).resolves.toEqual({ status: 503, retryAfter: expect.any(String) });
    });

    it("refuses a path it does not serve", async () => {
      await expect(status("/api/v1/sync/poke/v2")).resolves.toEqual({
        status: 400,
        retryAfter: null,
      });
    });

    it.each(["//", "http://["])(
      "answers 400 to the request target %s, and keeps serving",
      async (target) => {
        await expect(upgradeStatus(target)).resolves.toBe(400);
        await expect(
          status(POKE_ROUTE, { authorization: "Bearer device-1" }),
        ).resolves.toMatchObject({ status: 503 });
      },
    );
  });

  describe("once open", () => {
    beforeEach(() => {
      gateway.open();
      gateway.open();
    });

    it("refuses a socket without a session or with an unknown one", async () => {
      await expect(status(POKE_ROUTE)).resolves.toMatchObject({ status: 401 });
      await expect(
        status(POKE_ROUTE, { authorization: "Bearer unknown" }),
      ).resolves.toMatchObject({ status: 401 });
    });

    it("answers 500 when it cannot resolve the session", async () => {
      viewers.failing = true;

      await expect(
        status(POKE_ROUTE, { authorization: "Bearer device-1" }),
      ).resolves.toMatchObject({ status: 500 });
      expect(logger.messages("error")).toContain(
        "a poke socket could not be authenticated",
      );
    });

    it("sends the reached number on open, then each higher number of its organization only", async () => {
      numbers.reachedSeq = 4;
      const client = await connect("device-1");
      await until(() => client.seqs.length === 1);

      feed.emit({ organizationId: "organization-b", seq: 9 });
      for (const seq of [3, 4, 5]) {
        feed.emit({ organizationId: ORGANIZATION, seq });
        spacingPasses();
      }

      await until(() => client.seqs.length === 2);
      expect(client.seqs).toEqual([4, 5]);
    });

    describe("while changes follow each other", () => {
      it("pokes at once for the first, then once for all that came meanwhile, with the last", async () => {
        const client = await connect("device-1");
        await until(() => client.seqs.length === 1);

        for (let seq = 1; seq <= 1000; seq += 1) {
          feed.emit({ organizationId: ORGANIZATION, seq });
        }
        await until(() => client.seqs.length === 2);
        expect(client.seqs).toEqual([0, 1]);

        spacingPasses();
        await until(() => client.seqs.length === 3);
        expect(client.seqs).toEqual([0, 1, 1000]);
      });

      it("keeps the pokes apart as long as changes come, then announces the last", async () => {
        const client = await connect("device-1");
        await until(() => client.seqs.length === 1);

        feed.emit({ organizationId: ORGANIZATION, seq: 1 });
        feed.emit({ organizationId: ORGANIZATION, seq: 2 });
        spacingPasses();
        feed.emit({ organizationId: ORGANIZATION, seq: 4 });
        feed.emit({ organizationId: ORGANIZATION, seq: 3 });
        await until(() => client.seqs.length === 3);
        expect(client.seqs).toEqual([0, 1, 2]);

        spacingPasses();
        await until(() => client.seqs.length === 4);
        expect(client.seqs).toEqual([0, 1, 2, 4]);
      });

      it("pokes at once again after a quiet spell, and keeps no timer", async () => {
        const client = await connect("device-1");
        await until(() => client.seqs.length === 1);
        const timers = vi.getTimerCount();

        feed.emit({ organizationId: ORGANIZATION, seq: 1 });
        spacingPasses();
        expect(vi.getTimerCount()).toBe(timers);

        feed.emit({ organizationId: ORGANIZATION, seq: 2 });
        await until(() => client.seqs.length === 3);
        expect(client.seqs).toEqual([0, 1, 2]);
      });

      it("holds back no poke of another organization", async () => {
        const client = await connect("device-1");
        await until(() => client.seqs.length === 1);

        feed.emit({ organizationId: "organization-b", seq: 9 });
        feed.emit({ organizationId: ORGANIZATION, seq: 1 });

        await until(() => client.seqs.length === 2);
        expect(client.seqs).toEqual([0, 1]);
      });

      it("tells a socket opened meanwhile the reached number at once, and pokes it with the last", async () => {
        const early = await connect("device-1");
        await until(() => early.seqs.length === 1);
        feed.emit({ organizationId: ORGANIZATION, seq: 1 });
        feed.emit({ organizationId: ORGANIZATION, seq: 2 });

        numbers.reachedSeq = 2;
        const late = await connect("device-2");
        await until(() => late.seqs.length === 1);
        feed.emit({ organizationId: ORGANIZATION, seq: 3 });
        spacingPasses();

        await until(() => late.seqs.length === 2 && early.seqs.length === 3);
        expect(late.seqs).toEqual([2, 3]);
        expect(early.seqs).toEqual([0, 1, 3]);
      });

      it("pokes the others when a socket left while a poke waited", async () => {
        const gone = await connect("device-1");
        const signedOut = await connect("device-2");
        const kept = await connect("device-3");
        await until(() =>
          [gone, signedOut, kept].every(({ seqs }) => seqs.length === 1),
        );
        vi.advanceTimersByTime(PING_INTERVAL_MS - 1);
        feed.emit({ organizationId: ORGANIZATION, seq: 1 });
        feed.emit({ organizationId: ORGANIZATION, seq: 2 });

        gone.socket.terminate();
        accounts.signedIn.delete("device-2");
        vi.advanceTimersByTime(1);
        await signedOut.closed();
        spacingPasses();

        await until(() => kept.seqs.length === 3);
        expect(kept.seqs).toEqual([0, 1, 2]);
        expect(signedOut.seqs).toEqual([0, 1]);
      });

      it("forgets the poke that waited when it closes", async () => {
        const client = await connect("device-1");
        await until(() => client.seqs.length === 1);
        feed.emit({ organizationId: ORGANIZATION, seq: 1 });
        feed.emit({ organizationId: ORGANIZATION, seq: 2 });

        gateway.close();
        feed.emit({ organizationId: ORGANIZATION, seq: 3 });

        await client.closed();
        expect(vi.getTimerCount()).toBe(0);
      });
    });

    it("pokes every socket of the organization", async () => {
      const [first, second] = [
        await connect("device-1"),
        await connect("device-2"),
      ];

      feed.emit({ organizationId: ORGANIZATION, seq: 1 });

      await until(() => first.seqs.includes(1) && second.seqs.includes(1));
      expect([first.seqs, second.seqs]).toEqual([
        [0, 1],
        [0, 1],
      ]);
    });

    it("drops a socket whose reached number it cannot read", async () => {
      numbers.failing = true;
      const client = await connect("device-1");

      await expect(client.closed()).resolves.toBe(1006);
      expect(logger.messages("error")).toContain(
        "a poke socket could not read the reached number",
      );
    });

    it("terminates a socket that stops answering its pings", async () => {
      const client = await connect("device-1", { autoPong: false });

      pingRound();
      pingRound();

      await expect(client.closed()).resolves.toBe(1006);
    });

    it("closes the socket of a signed-out device at the next ping round", async () => {
      const kept = await connect("device-1");
      const signedOut = await connect("device-2");

      accounts.signedIn.delete("device-2");
      pingRound();

      await expect(signedOut.closed()).resolves.toBe(
        POKE_CLOSE_CODES.SIGNED_OUT,
      );
      expect(kept.closedWith).toBeNull();
    });

    it("keeps its sockets when it cannot read which devices are signed in", async () => {
      accounts.failing = true;
      const client = await connect("device-1");

      pingRound();
      await until(() =>
        logger
          .messages("error")
          .includes("the poke sockets' devices could not be read"),
      );
      expect(client.closedWith).toBeNull();
    });

    it("skips a poke while the socket's buffer is full, and sends the next one", async () => {
      const client = await connect("device-1");
      await until(() => client.seqs.length === 1);
      const buffered = vi
        .spyOn(WebSocket.prototype, "bufferedAmount", "get")
        .mockReturnValue(64 * 1024 + 1);

      try {
        feed.emit({ organizationId: ORGANIZATION, seq: 1 });
      } finally {
        buffered.mockRestore();
      }
      spacingPasses();
      feed.emit({ organizationId: ORGANIZATION, seq: 2 });

      await until(() => client.seqs.length === 2);
      expect(client.seqs).toEqual([0, 2]);
    });

    it("starts no devices check while the previous one is still reading", async () => {
      accounts.held = () => null;
      await connect("device-1");
      pingRound();
      await until(() => accounts.reads === 1);

      pingRound();
      pingRound();
      pingRound();
      expect(accounts.reads).toBe(1);

      accounts.held?.();
      accounts.held = null;
      await new Promise((resolve) => setImmediate(resolve));
      pingRound();
      await until(() => accounts.reads === 2);
    });

    it("keeps a socket that answers its pings, round after round", async () => {
      const client = await connect("device-1");
      const pings = vi.fn();
      client.socket.on("ping", pings);

      for (let round = 1; round <= 3; round += 1) {
        pingRound();
        await until(() => pings.mock.calls.length === round);
        await new Promise((resolve) => {
          client.socket.once("pong", resolve);
          client.socket.ping();
        });
      }

      expect(client.closedWith).toBeNull();
      feed.emit({ organizationId: ORGANIZATION, seq: 7 });
      await until(() => client.seqs.includes(7));
    });

    it("asks to come back later, and pings no more, once it closed", async () => {
      expect(vi.getTimerCount()).toBe(1);

      gateway.close();
      gateway.close();

      expect(vi.getTimerCount()).toBe(0);
      await expect(
        status(POKE_ROUTE, { authorization: "Bearer device-1" }),
      ).resolves.toEqual({ status: 503, retryAfter: expect.any(String) });
    });

    it("terminates every socket when it closes", async () => {
      const client = await connect("device-1");

      gateway.close();

      await expect(client.closed()).resolves.toBe(1006);
    });
  });
});

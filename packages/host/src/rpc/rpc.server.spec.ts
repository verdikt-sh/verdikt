import { MessageChannel, type MessagePort } from "node:worker_threads";

import { createORPCClient } from "@orpc/client";
import {
  postMessagePortMessage,
  RPCLink,
  type SupportedMessagePort,
} from "@orpc/client/message-port";
import { type ContractRouterClient, oc } from "@orpc/contract";
import { implement } from "@orpc/server";
import {
  ArgumentInvalidException,
  DatabaseDiskFullException,
} from "@repo/core/libs/exceptions/exception";
import { SessionAlreadyRunningException } from "@repo/core/modules/session/domain/session/session.exceptions";
import type { HostServices } from "@repo/host/rpc/host.router";
import {
  HostRpcServer,
  type RpcFailure,
  type ServerPort,
} from "@repo/host/rpc/rpc.server";
import { TERMINAL_PORT_FRAME } from "@repo/sdk/terminal-channel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const contract = {
  ping: oc,
  hang: oc,
  fail: oc,
  refuse: oc,
  overflow: oc,
  watch: oc,
  follow: oc,
};

const unusedContext = {} as HostServices;

function bytesOf(data: unknown): unknown {
  if (typeof data === "string") {
    return new TextEncoder().encode(data).buffer;
  }
  if (data instanceof Uint8Array) {
    return data.slice().buffer;
  }
  return data;
}

function clientOver(
  port: SupportedMessagePort,
  headers: Record<string, string> = {},
): ContractRouterClient<typeof contract> {
  return createORPCClient(new RPCLink({ port, headers }));
}

function streamOf(value: unknown): AsyncIterator<unknown> {
  return value as AsyncIterator<unknown>;
}

function closeOf(port: MessagePort): { closed: boolean } {
  const seen = { closed: false };
  port.on("close", () => {
    seen.closed = true;
  });
  return seen;
}

describe("HostRpcServer", () => {
  let channel: MessageChannel;
  let failures: RpcFailure[];
  let aborted: boolean;
  let hanging: boolean;
  let server: HostRpcServer;

  beforeEach(() => {
    channel = new MessageChannel();
    failures = [];
    aborted = false;
    hanging = false;
    const os = implement(contract);
    const router = os.router({
      ping: os.ping.handler(() => "pong"),
      fail: os.fail.handler(() => {
        throw new Error("boom");
      }),
      refuse: os.refuse.handler(() => {
        throw new SessionAlreadyRunningException(
          "a claude of this session is still running",
        );
      }),
      overflow: os.overflow.handler(() => {
        throw new DatabaseDiskFullException("the disk is full");
      }),
      watch: os.watch.handler(async function* () {
        yield 1;
        await Promise.reject(new ArgumentInvalidException("no such argument"));
      }),
      follow: os.follow.handler(async function* ({ signal }) {
        yield 1;
        await new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("the page left"));
          });
        });
      }),
      hang: os.hang.handler(
        ({ signal }) =>
          new Promise((resolve) => {
            hanging = true;
            signal?.addEventListener("abort", () => {
              aborted = true;
              resolve(null);
            });
          }),
      ),
    });
    server = new HostRpcServer(router as never, (error) => {
      failures.push(error);
    });
  });

  afterEach(() => {
    channel.port1.close();
  });

  it("refuses a port it has no means to listen to", () => {
    const port = {
      postMessage: () => {},
      start: () => {},
      close: () => {},
      onMessage: { addListener: () => {} },
      onDisconnect: { addListener: () => {} },
    } satisfies ServerPort;

    expect(() => {
      server.connect(port, unusedContext);
    }).toThrow(TypeError);
  });

  it("starts a port only once it listens, so a call that waited in it is not lost", () => {
    const steps: string[] = [];
    const port = {
      postMessage: () => {},
      addEventListener: (event: string) => {
        steps.push(event);
      },
      start: () => {
        steps.push("start");
      },
      close: () => {},
    } satisfies ServerPort;

    server.connect(port, unusedContext);

    expect(steps.at(-1)).toBe("start");
    expect(steps).toContain("message");
  });

  it.each([
    ["0198-abc_1", "0198-abc_1"],
    ["not an id\nforged line", null],
  ])(
    "reports a failed call with its procedure and request id %j",
    async (header, requestId) => {
      server.connect(channel.port2, unusedContext);
      const client = clientOver(channel.port1, { "x-request-id": header });
      channel.port1.start();

      await expect(client.fail()).rejects.toThrow("Internal server error");

      expect(failures).toEqual([
        {
          error: expect.any(Error),
          procedure: "fail",
          requestId,
          level: "error",
        },
      ]);
    },
  );

  it("reports a refusal the page reads by its code as a warning, with its procedure and request id", async () => {
    server.connect(channel.port2, unusedContext);
    const client = clientOver(channel.port1, { "x-request-id": "r-2" });
    channel.port1.start();

    await expect(client.refuse()).rejects.toMatchObject({
      code: "SESSION.ALREADY_RUNNING",
    });

    expect(failures).toEqual([
      {
        error: expect.any(SessionAlreadyRunningException),
        procedure: "refuse",
        requestId: "r-2",
        level: "warn",
      },
    ]);
  });

  it("reports a coded failure the server would answer with a 5xx as an error", async () => {
    server.connect(channel.port2, unusedContext);
    const client = clientOver(channel.port1, { "x-request-id": "r-3" });
    channel.port1.start();

    await expect(client.overflow()).rejects.toMatchObject({
      code: "DATABASE.DISK_FULL",
    });

    expect(failures).toEqual([
      {
        error: expect.any(DatabaseDiskFullException),
        procedure: "overflow",
        requestId: "r-3",
        level: "error",
      },
    ]);
  });

  it("reports a stream that breaks after it started, and tells the page its code", async () => {
    server.connect(channel.port2, unusedContext);
    const client = clientOver(channel.port1, { "x-request-id": "r-1" });
    channel.port1.start();
    const stream = streamOf(await client.watch());
    await expect(stream.next()).resolves.toMatchObject({ value: 1 });

    await expect(stream.next()).rejects.toMatchObject({
      code: "GENERIC.ARGUMENT_INVALID",
    });

    expect(failures).toEqual([
      {
        error: expect.any(ArgumentInvalidException),
        procedure: "watch",
        requestId: "r-1",
        level: "warn",
      },
    ]);
  });

  it("answers a request that comes as an ArrayBuffer", async () => {
    server.connect(channel.port2, unusedContext);
    const real = channel.port1;
    const client = clientOver({
      postMessage: (data: unknown) => {
        postMessagePortMessage(real, bytesOf(data));
      },
      addEventListener: real.addEventListener.bind(real),
    });
    real.start();

    await expect(client.ping()).resolves.toBe("pong");
    expect(failures).toEqual([]);
  });

  it("closes a terminal port nobody takes, and reports it", async () => {
    server.connect(channel.port2, unusedContext);
    const terminal = new MessageChannel();
    const pageSide = closeOf(terminal.port1);

    channel.port1.postMessage(
      { type: TERMINAL_PORT_FRAME, terminalId: "unwanted" },
      [terminal.port2],
    );

    await vi.waitFor(() => {
      expect(pageSide.closed).toBe(true);
    });
    expect(failures).toHaveLength(1);
  });

  it("hands a terminal port to who takes them, with its terminal, and goes on answering calls", async () => {
    const taken: { terminalId: string; port: ServerPort }[] = [];
    server.acceptTerminalPorts((terminalId, port) => {
      taken.push({ terminalId, port });
    });
    server.connect(channel.port2, unusedContext);
    const terminal = new MessageChannel();
    const pageSide = closeOf(terminal.port1);

    channel.port1.postMessage(
      { type: TERMINAL_PORT_FRAME, terminalId: "terminal-1" },
      [terminal.port2],
    );
    const client = clientOver(channel.port1);
    channel.port1.start();

    await expect(client.ping()).resolves.toBe("pong");
    expect(taken.map(({ terminalId }) => terminalId)).toEqual(["terminal-1"]);
    expect(pageSide.closed).toBe(false);
    expect(failures).toEqual([]);
    taken[0]?.port.close();
  });

  it("reports a terminal frame that brings no port, and takes nothing", async () => {
    const taken = vi.fn();
    server.acceptTerminalPorts(taken);
    server.connect(channel.port2, unusedContext);

    channel.port1.postMessage({
      type: TERMINAL_PORT_FRAME,
      terminalId: "terminal-1",
    });

    await vi.waitFor(() => {
      expect(failures).toEqual([
        {
          error: new Error("a terminal port frame came without a port"),
          procedure: null,
          requestId: null,
          level: "error",
        },
      ]);
    });
    expect(taken).not.toHaveBeenCalled();
  });

  it.each(["not json", "{}", 3])(
    "reports the frame %j it cannot read, and answers the next call",
    async (frame) => {
      server.connect(channel.port2, unusedContext);
      channel.port1.postMessage(frame);
      const client = clientOver(channel.port1);
      channel.port1.start();

      await expect(client.ping()).resolves.toBe("pong");

      expect(failures).toEqual([
        {
          error: expect.any(Error),
          procedure: null,
          requestId: null,
          level: "error",
        },
      ]);
    },
  );

  it("reports no failure for a stream the page left", async () => {
    server.connect(channel.port2, unusedContext);
    const client = clientOver(channel.port1);
    channel.port1.start();
    const stream = streamOf(await client.follow());
    await expect(stream.next()).resolves.toMatchObject({ value: 1 });

    channel.port1.close();

    await vi.waitFor(() => {
      expect(aborted).toBe(true);
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(failures).toEqual([]);
  });

  it("keeps a page connected when another one closes", async () => {
    const other = new MessageChannel();
    server.connect(channel.port2, unusedContext);
    server.connect(other.port2, unusedContext);
    const client = clientOver(channel.port1);
    channel.port1.start();

    other.port1.close();
    await new Promise((resolve) => {
      other.port2.on("close", resolve);
    });

    await expect(client.ping()).resolves.toBe("pong");
    expect(failures).toEqual([]);
  });

  it("reports a message event that carries nothing", async () => {
    const inner = channel.port2;
    server.connect(
      {
        postMessage: (data: unknown) => {
          postMessagePortMessage(inner, data);
        },
        on: (event: string, listener: () => void) => {
          if (event === "message") {
            inner.on("message", () => {
              listener();
            });
          }
        },
        start: () => {
          inner.start();
        },
        close: () => {
          inner.close();
        },
      },
      unusedContext,
    );

    channel.port1.postMessage("dropped by the port");

    await vi.waitFor(() => {
      expect(failures).toEqual([
        {
          error: new TypeError("an rpc frame is not text or bytes"),
          procedure: null,
          requestId: null,
          level: "error",
        },
      ]);
    });
  });

  it("aborts what is in flight when the port closes", async () => {
    server.connect(channel.port2, unusedContext);
    const client = clientOver(channel.port1);
    channel.port1.start();
    void client.hang().catch(() => null);
    await vi.waitFor(() => {
      expect(hanging).toBe(true);
    });

    channel.port1.close();

    await vi.waitFor(() => {
      expect(aborted).toBe(true);
    });
  });
});

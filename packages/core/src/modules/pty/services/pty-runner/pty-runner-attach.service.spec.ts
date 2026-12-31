import { EventEmitter } from "node:events";
import { MessageChannel, type MessagePort } from "node:worker_threads";

import { postMessagePortMessage } from "@orpc/client/message-port";
import type { SpawnedPty } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import {
  type FakePtyScreen,
  FakePtyScreenAdapter,
} from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import {
  type FakePty,
  FakePtyAdapter,
} from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { portsSettled } from "@repo/core/test-utils/ports-settled";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WINDOW = 131_072;
const ABOVE_PAUSE = 100_001;

function firstOf<T>(items: T[]): T {
  const [first] = items;
  if (first === undefined) {
    throw new Error("nothing was opened");
  }
  return first;
}

function charsIn(frames: unknown[]): number {
  return frames.reduce<number>(
    (total, frame) => total + (typeof frame === "string" ? frame.length : 0),
    0,
  );
}

function snapshotsIn(frames: unknown[]): string[] {
  return frames.flatMap((frame) => {
    const snapshot: unknown =
      typeof frame === "object" && frame !== null
        ? Reflect.get(frame, "snapshot")
        : undefined;
    return typeof snapshot === "string" ? [snapshot] : [];
  });
}

function spawnRequest(requestId: string) {
  return {
    type: "spawn",
    requestId,
    terminalId: "terminal-1",
    withPort: true,
    spawn: {
      command: "claude",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: 24 },
      statusReports: false,
      lastScreen: false,
    },
  };
}

describe("PtyRunnerService serving attaches on the host's channel", () => {
  let host: MessagePort;
  let replies: unknown[];
  let logger: FakeLoggerAdapter;
  let ptys: FakePtyAdapter;
  const pages: MessagePort[] = [];

  beforeEach(() => {
    const link = new MessageChannel();
    host = link.port1;
    const ownReplies: unknown[] = [];
    replies = ownReplies;
    host.on("message", (reply: unknown) => {
      ownReplies.push(reply);
    });
    logger = new FakeLoggerAdapter();
    ptys = new FakePtyAdapter();
    void new PtyRunnerService(ptys, new FakePtyScreenAdapter(), logger).serve(
      link.port2,
    );
  });

  afterEach(() => {
    host.close();
    for (const page of pages.splice(0)) {
      page.close();
    }
  });

  function attachPort(attachId: string): {
    frames: unknown[];
    closed: () => boolean;
  } {
    const page = new MessageChannel();
    pages.push(page.port1);
    const frames: unknown[] = [];
    let closed = false;
    page.port1.on("message", (frame: unknown) => {
      frames.push(frame);
    });
    page.port1.on("close", () => {
      closed = true;
    });
    postMessagePortMessage(
      host,
      { type: "attach", terminalId: "terminal-1", attachId },
      [page.port2],
    );
    return { frames, closed: () => closed };
  }

  function sendSpawn(requestId: string): void {
    const page = new MessageChannel();
    pages.push(page.port1);
    postMessagePortMessage(host, spawnRequest(requestId), [page.port2]);
  }

  it("carries an attach's port to its terminal, and reports each closed port with the attach that brought it", async () => {
    sendSpawn("request-1");
    await vi.waitFor(() => {
      expect(replies).toHaveLength(1);
    });
    const [first] = pages;
    first?.close();
    await vi.waitFor(() => {
      expect(replies).toContainEqual({
        type: "port-closed",
        terminalId: "terminal-1",
        attachId: null,
      });
    });
    const second = new MessageChannel();
    pages.push(second.port1);
    const frames: unknown[] = [];
    second.port1.on("message", (frame: unknown) => {
      frames.push(frame);
    });

    postMessagePortMessage(
      host,
      { type: "attach", terminalId: "terminal-1", attachId: "attach-1" },
      [second.port2],
    );
    await vi.waitFor(() => {
      expect(snapshotsIn(frames)).toHaveLength(1);
    });
    second.port1.close();

    await vi.waitFor(() => {
      expect(replies).toContainEqual({
        type: "port-closed",
        terminalId: "terminal-1",
        attachId: "attach-1",
      });
    });
  });

  async function exitWhileAway(): Promise<void> {
    sendSpawn("request-1");
    await vi.waitFor(() => {
      expect(replies).toHaveLength(1);
    });
    firstOf(pages).close();
    await vi.waitFor(() => {
      expect(replies).toContainEqual(
        expect.objectContaining({ type: "port-closed" }),
      );
    });
  }

  async function exitedSeen(): Promise<void> {
    firstOf(ptys.spawned).exit({ code: 3, signal: null, error: null });
    await vi.waitFor(() => {
      expect(replies).toContainEqual(
        expect.objectContaining({ type: "exited" }),
      );
    });
  }

  it("serves the final screen of a program that exited while away to one attach, and closes any later one", async () => {
    await exitWhileAway();
    await exitedSeen();

    const attached = attachPort("attach-1");

    await vi.waitFor(() => {
      expect(attached.closed()).toBe(true);
    });
    expect(attached.frames).toEqual([
      { snapshot: expect.any(String) },
      { exit: { code: 3, signal: null } },
    ]);
    const late = attachPort("attach-2");
    await vi.waitFor(() => {
      expect(late.closed()).toBe(true);
    });
    expect(late.frames).toEqual([]);
  });

  it("lets go of a program that exited while away once the host disposes it", async () => {
    await exitWhileAway();
    postMessagePortMessage(host, { type: "dispose", terminalId: "terminal-1" });
    await exitedSeen();

    const late = attachPort("attach-1");

    await vi.waitFor(() => {
      expect(late.closed()).toBe(true);
    });
    expect(late.frames).toEqual([]);
  });

  it("closes the port of an attach for no running terminal, and logs an attach without a port", async () => {
    const page = new MessageChannel();
    let closed = false;
    page.port1.on("close", () => {
      closed = true;
    });

    const attach = { type: "attach", terminalId: "unknown", attachId: "a" };
    postMessagePortMessage(host, attach, [page.port2]);
    postMessagePortMessage(host, attach);

    await vi.waitFor(() => {
      expect(closed).toBe(true);
    });
    await vi.waitFor(() => {
      expect(logger.entries).toEqual([
        expect.objectContaining({
          message: "attach request carried no terminal port",
        }),
      ]);
    });
  });
});

describe("PtyRunnerService for a terminal whose page went away", () => {
  let ptys: FakePtyAdapter;
  let screens: FakePtyScreenAdapter;
  let ports: MessagePort[];

  beforeEach(() => {
    ptys = new FakePtyAdapter();
    screens = new FakePtyScreenAdapter();
    ports = [];
  });

  afterEach(() => {
    for (const port of ports.splice(0)) {
      port.close();
    }
  });

  interface PagePort {
    page: MessagePort;
    terminalPort: MessagePort;
    frames: unknown[];
    closed: () => boolean;
  }

  function pagePort(): PagePort {
    const channel = new MessageChannel();
    const frames: unknown[] = [];
    let closed = false;
    channel.port1.on("message", (frame: unknown) => {
      frames.push(frame);
    });
    channel.port1.on("close", () => {
      closed = true;
    });
    ports.push(channel.port1);
    return {
      page: channel.port1,
      terminalPort: channel.port2,
      frames,
      closed: () => closed,
    };
  }

  function open(): {
    pty: FakePty;
    first: PagePort;
    spawned: SpawnedPty;
    portClosed: ReturnType<typeof vi.fn>;
  } {
    const first = pagePort();
    const portClosed = vi.fn();
    const spawned = new PtyRunnerService(
      ptys,
      screens,
      new FakeLoggerAdapter(),
    ).run({
      terminalId: "terminal-1",
      terminalPort: first.terminalPort,
      command: "/bin/cat",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: 24 },
      onPortClosed: portClosed,
    });
    return { pty: firstOf(ptys.spawned), first, spawned, portClosed };
  }

  function screen(): FakePtyScreen {
    return firstOf(screens.opened);
  }

  it("tells the host once the page's port closes while the program runs", async () => {
    const { first, portClosed } = open();

    first.page.close();

    await vi.waitFor(() => {
      expect(portClosed).toHaveBeenCalledTimes(1);
    });
  });

  it("does not tell the host about a port it closed itself after the program's end", async () => {
    const { pty, first, portClosed } = open();

    pty.exit({ code: 0, signal: null, error: null });
    await vi.waitFor(() => {
      expect(first.closed()).toBe(true);
    });
    await portsSettled();

    expect(portClosed).not.toHaveBeenCalled();
  });

  it("keeps the screen reading once the port closed, and never holds the program back", async () => {
    const { pty, first } = open();
    first.page.close();
    await portsSettled();

    pty.emit("x".repeat(WINDOW + ABOVE_PAUSE));
    pty.emit("\nwhile away\n");
    await portsSettled();

    expect(pty.paused).toBe(false);
    expect(screen().text()).toContain("while away");
  });

  it("answers an attach with the snapshot on the new port, then the live output", async () => {
    const { pty, first, spawned } = open();
    pty.emit("before\n");
    first.page.close();
    await portsSettled();
    pty.emit("while away\n");
    const second = pagePort();

    spawned.attach(second.terminalPort);

    await vi.waitFor(() => {
      expect(snapshotsIn(second.frames)).toEqual(["before\nwhile away\n"]);
    });
    pty.emit("live\n");
    await vi.waitFor(() => {
      expect(second.frames).toEqual([
        { snapshot: "before\nwhile away\n" },
        "live\n",
      ]);
    });
  });

  it("counts what the new page acknowledges from zero", async () => {
    const { pty, first, spawned } = open();
    pty.emit("a".repeat(WINDOW));
    await portsSettled();
    first.page.close();
    await portsSettled();
    const second = pagePort();
    spawned.attach(second.terminalPort);
    await vi.waitFor(() => {
      expect(snapshotsIn(second.frames)).toHaveLength(1);
    });

    pty.emit("b".repeat(WINDOW + 10));
    await vi.waitFor(() => {
      expect(charsIn(second.frames)).toBe(WINDOW);
    });
    postMessagePortMessage(second.page, 10);

    await vi.waitFor(() => {
      expect(charsIn(second.frames)).toBe(WINDOW + 10);
    });
  });

  it("takes input on the new port", async () => {
    const { pty, first, spawned } = open();
    first.page.close();
    const second = pagePort();
    spawned.attach(second.terminalPort);

    postMessagePortMessage(second.page, "again\r");

    await vi.waitFor(() => {
      expect(pty.written).toEqual(["again\r"]);
    });
  });

  it("closes the old port when attached while it is still open, without telling the host", async () => {
    const { first, spawned, portClosed } = open();
    const second = pagePort();

    spawned.attach(second.terminalPort);

    await vi.waitFor(() => {
      expect(first.closed()).toBe(true);
    });
    await vi.waitFor(() => {
      expect(snapshotsIn(second.frames)).toHaveLength(1);
    });
    expect(portClosed).not.toHaveBeenCalled();
    expect(second.closed()).toBe(false);
  });

  it("takes no input from, and is not told the close of, a port an attach replaced", async () => {
    const replaced = Object.assign(new EventEmitter(), {
      postMessage: vi.fn(),
      start: vi.fn(),
      close: vi.fn(),
    });
    const portClosed = vi.fn();
    const spawned = new PtyRunnerService(
      ptys,
      screens,
      new FakeLoggerAdapter(),
    ).run({
      terminalId: "terminal-1",
      terminalPort: replaced,
      command: "/bin/cat",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: 24 },
      onPortClosed: portClosed,
    });
    const second = pagePort();
    spawned.attach(second.terminalPort);

    replaced.emit("message", { data: "old\r" });
    replaced.emit("close");
    postMessagePortMessage(second.page, "new\r");

    await vi.waitFor(() => {
      expect(firstOf(ptys.spawned).written).toEqual(["new\r"]);
    });
    expect(replaced.close).toHaveBeenCalled();
    expect(portClosed).not.toHaveBeenCalled();
  });

  it("tells the host again when the attached port closes in its turn", async () => {
    const { first, spawned, portClosed } = open();
    first.page.close();
    await vi.waitFor(() => {
      expect(portClosed).toHaveBeenCalledTimes(1);
    });
    const second = pagePort();
    spawned.attach(second.terminalPort);

    second.page.close();

    await vi.waitFor(() => {
      expect(portClosed).toHaveBeenCalledTimes(2);
    });
  });

  it("closes the port brought to a program that exited while its page was there", async () => {
    const { pty, first, spawned } = open();
    first.page.close();
    pty.exit({ code: 0, signal: null, error: null });
    await spawned.exited;
    const second = pagePort();

    spawned.attach(second.terminalPort);

    await vi.waitFor(() => {
      expect(second.closed()).toBe(true);
    });
    expect(second.frames).toEqual([]);
  });

  async function exitedWhileAway(): Promise<{
    pty: FakePty;
    spawned: SpawnedPty;
  }> {
    const { pty, first, spawned } = open();
    pty.emit("before\n");
    first.page.close();
    await portsSettled();
    pty.emit("last words\n");
    pty.exit({ code: 3, signal: null, error: null });
    await spawned.exited;
    await portsSettled();
    return { pty, spawned };
  }

  it("answers an attach to a program that exited while away with its final screen, then its exit, then closes the port", async () => {
    const { spawned } = await exitedWhileAway();
    expect(screen().disposed).toBe(false);
    const second = pagePort();

    spawned.attach(second.terminalPort);

    await vi.waitFor(() => {
      expect(second.closed()).toBe(true);
    });
    expect(second.frames).toEqual([
      { snapshot: "before\nlast words\n" },
      { exit: { code: 3, signal: null } },
    ]);
    expect(screen().disposed).toBe(true);
  });

  it("sends after the final screen what the program printed while it was taken", async () => {
    const { pty, spawned } = await exitedWhileAway();
    const second = pagePort();

    spawned.attach(second.terminalPort);
    pty.emit("trailing\n");

    await vi.waitFor(() => {
      expect(second.closed()).toBe(true);
    });
    expect(second.frames).toEqual([
      { snapshot: "before\nlast words\n" },
      "trailing\n",
      { exit: { code: 3, signal: null } },
    ]);
  });

  it("keeps the screen of a program that exited while away until its owner disposes it, then closes any later attach", async () => {
    const { spawned } = await exitedWhileAway();

    spawned.dispose();

    expect(screen().disposed).toBe(true);
    const second = pagePort();
    spawned.attach(second.terminalPort);
    await vi.waitFor(() => {
      expect(second.closed()).toBe(true);
    });
    expect(second.frames).toEqual([]);
  });

  it("lets go of the screen of a program disposed while away once it exits", async () => {
    const { pty, first, spawned } = open();
    first.page.close();
    await portsSettled();

    spawned.dispose();
    expect(screen().disposed).toBe(false);
    pty.exit({ code: 0, signal: null, error: null });

    await vi.waitFor(() => {
      expect(screen().disposed).toBe(true);
    });
  });

  it("finishes the final screen of an attach disposed while it is taken", async () => {
    const { spawned } = await exitedWhileAway();
    const second = pagePort();

    spawned.attach(second.terminalPort);
    spawned.dispose();

    await vi.waitFor(() => {
      expect(second.closed()).toBe(true);
    });
    expect(snapshotsIn(second.frames)).toEqual(["before\nlast words\n"]);
    expect(screen().disposed).toBe(true);
  });
});

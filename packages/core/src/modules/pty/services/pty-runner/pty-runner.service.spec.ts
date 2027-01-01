import { EventEmitter } from "node:events";
import { MessageChannel, type MessagePort } from "node:worker_threads";

import { postMessagePortMessage } from "@orpc/client/message-port";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { FLOW_LIMITS } from "@repo/core/libs/process/flow-control";
import type { SpawnedPty } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import {
  type FakePtyScreen,
  FakePtyScreenAdapter,
} from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import type { PtyScreenPort } from "@repo/core/modules/pty/adapters/pty-screen/pty-screen.port";
import { XtermPtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/xterm-pty-screen.adapter";
import {
  type FakePty,
  FakePtyAdapter,
} from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { PTY_INPUT_MAX_CHARS } from "@repo/core/modules/pty/pty.config";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { portsSettled } from "@repo/core/test-utils/ports-settled";
import { Terminal } from "@xterm/headless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "hunter2-typed-by-the-user";

describe("PtyRunnerService", () => {
  let ptys: FakePtyAdapter;
  let logger: FakeLoggerAdapter;
  let channel: MessageChannel;
  let page: MessagePort;
  let received: unknown[];
  let link: { closed: boolean };
  let spawned: SpawnedPty;

  beforeEach(() => {
    ptys = new FakePtyAdapter();
    logger = new FakeLoggerAdapter();
    channel = new MessageChannel();
    page = channel.port1;
    const ownLink = { closed: false };
    link = ownLink;
    const ownFrames: unknown[] = [];
    received = ownFrames;
    page.on("message", (frame: unknown) => {
      ownFrames.push(frame);
    });
    page.on("close", () => {
      ownLink.closed = true;
    });
    spawned = new PtyRunnerService(
      ptys,
      new FakePtyScreenAdapter(),
      logger,
    ).run({
      terminalId: "terminal-1",
      terminalPort: channel.port2,
      command: "/bin/cat",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: 24 },
      onPortClosed: () => {},
    });
  });

  afterEach(() => {
    page.close();
  });

  function pty(): FakePty {
    const [first] = ptys.spawned;
    if (first === undefined) {
      throw new Error("no pty was spawned");
    }
    return first;
  }

  it("writes what the page sends and sends back what the program prints", async () => {
    postMessagePortMessage(page, "ls\r");

    await vi.waitFor(() => {
      expect(received).toEqual(["ls\r"]);
    });
    expect(pty().written).toEqual(["ls\r"]);
    expect(spawned.pid).toBe(pty().pid);
  });

  it("refuses an input over the limit, or a frame that is neither text nor a number, without closing the terminal", async () => {
    postMessagePortMessage(page, "x".repeat(PTY_INPUT_MAX_CHARS + 1));
    postMessagePortMessage(page, { input: "ls" });
    postMessagePortMessage(page, "after\r");

    await vi.waitFor(() => {
      expect(received).toEqual(["after\r"]);
    });
    expect(pty().written).toEqual(["after\r"]);
    expect(link.closed).toBe(false);
    expect(logger.entries.map((entry) => entry.message)).toEqual([
      "terminal frame refused",
      "terminal frame refused",
    ]);
  });

  it("accepts an input of exactly the limit", async () => {
    postMessagePortMessage(page, "y".repeat(PTY_INPUT_MAX_CHARS));

    await vi.waitFor(() => {
      expect(pty().written).toHaveLength(1);
    });
  });

  it("never logs what was typed", async () => {
    postMessagePortMessage(page, SECRET.repeat(PTY_INPUT_MAX_CHARS));
    postMessagePortMessage(page, `${SECRET}\r`);

    await vi.waitFor(() => {
      expect(received).toHaveLength(1);
    });
    expect(JSON.stringify(logger.entries)).not.toContain(SECRET);
  });

  it("sends an exit frame, then closes the port, when the program exits", async () => {
    pty().exit({ code: 3, signal: null, error: null });

    await vi.waitFor(() => {
      expect(link.closed).toBe(true);
    });
    expect(received).toEqual([{ exit: { code: 3, signal: null } }]);
    await expect(spawned.exited).resolves.toEqual({
      code: 3,
      signal: null,
      error: null,
    });
  });

  it("tells the page a shell Verdikt stopped ended by a signal, though the shell exits with a code", async () => {
    await spawned.beforeStop();
    pty().exit({ code: 1, signal: null, error: null });

    await vi.waitFor(() => {
      expect(received).toEqual([{ exit: { code: null, signal: "SIGHUP" } }]);
    });
    await expect(spawned.exited).resolves.toMatchObject({
      code: 1,
      signal: null,
    });
  });

  it("lets a failed spawn through", () => {
    const failing = new FakePtyAdapter();
    failing.spawnFailure = "no pty";
    const { port2 } = new MessageChannel();

    expect(() =>
      new PtyRunnerService(failing, new FakePtyScreenAdapter(), logger).run({
        terminalId: "terminal-2",
        terminalPort: port2,
        command: "/bin/cat",
        args: [],
        cwd: "/",
        env: {},
        size: { cols: 80, rows: 24 },
        onPortClosed: () => {},
      }),
    ).toThrow("no pty");
    port2.close();
  });

  it("resizes and disposes the pty it runs", () => {
    spawned.resize({ cols: 120, rows: 40 });
    spawned.dispose();

    expect(pty().size).toEqual({ cols: 120, rows: 40 });
    expect(pty().disposed).toBe(true);
  });
});

function spawnRequest(requestId: string, terminalId = "terminal-1") {
  return {
    type: "spawn",
    requestId,
    terminalId,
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

function emittingPort() {
  return Object.assign(new EventEmitter(), {
    postMessage: () => {},
    start: () => {},
    close: () => {},
  });
}

function failToServe(): never {
  throw new Error("the terminal broke");
}

describe("PtyRunnerService serving the host's channel", () => {
  let host: MessagePort;
  let replies: unknown[];
  let logger: FakeLoggerAdapter;
  let ptys: FakePtyAdapter;
  let served: Promise<void>;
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
    served = new PtyRunnerService(
      ptys,
      new FakePtyScreenAdapter(),
      logger,
    ).serve(link.port2);
  });

  afterEach(() => {
    host.close();
    for (const page of pages.splice(0)) {
      page.close();
    }
  });

  function sendSpawn(requestId: string, terminalId?: string): void {
    const page = new MessageChannel();
    pages.push(page.port1);
    postMessagePortMessage(host, spawnRequest(requestId, terminalId), [
      page.port2,
    ]);
  }

  it("is done serving once the host's channel closes", async () => {
    host.close();

    await expect(served).resolves.toBeUndefined();
  });

  it("keeps the newer pty of a terminal when an older one with its id exits", async () => {
    sendSpawn("request-1");
    sendSpawn("request-2");
    await vi.waitFor(() => {
      expect(ptys.spawned).toHaveLength(2);
    });
    const [older, newer] = ptys.spawned;

    older?.exit({ code: 0, signal: null, error: null });
    await vi.waitFor(() => {
      expect(replies).toContainEqual(
        expect.objectContaining({ type: "exited", terminalId: "terminal-1" }),
      );
    });
    postMessagePortMessage(host, {
      type: "resize",
      terminalId: "terminal-1",
      size: { cols: 100, rows: 30 },
    });

    await vi.waitFor(() => {
      expect(newer?.size).toEqual({ cols: 100, rows: 30 });
    });
  });

  it("logs a request or a page's frame that fails on one terminal, and goes on serving the others", async () => {
    sendSpawn("request-1");
    sendSpawn("request-2", "terminal-2");
    await vi.waitFor(() => {
      expect(ptys.spawned).toHaveLength(2);
    });
    const [broken, other] = ptys.spawned;
    Object.assign(broken ?? {}, {
      resize: failToServe,
      write: failToServe,
    });

    const [brokenPage] = pages;
    if (brokenPage === undefined) {
      throw new Error("no page was opened");
    }
    postMessagePortMessage(brokenPage, SECRET);
    for (const terminalId of ["terminal-1", "terminal-2"]) {
      postMessagePortMessage(host, {
        type: "resize",
        terminalId,
        size: { cols: 100, rows: 30 },
      });
    }

    await vi.waitFor(() => {
      expect(other?.size).toEqual({ cols: 100, rows: 30 });
      expect(logger.entries).toHaveLength(2);
    });
    expect(logger.entries).toEqual(
      expect.arrayContaining(
        ["page frame", "resize"].map((request) =>
          expect.objectContaining({
            message: "serving a terminal failed",
            fields: {
              terminalId: "terminal-1",
              request,
              error: "the terminal broke",
            },
          }),
        ),
      ),
    );
    expect(JSON.stringify(logger.entries)).not.toContain(SECRET);
  });

  it("lets an error through when a page's frame carries a program's output, whose loss would not show", async () => {
    const page = emittingPort();
    new PtyRunnerService(ptys, new FakePtyScreenAdapter(), logger).run({
      ...spawnRequest("request-1").spawn,
      terminalId: "terminal-1",
      terminalPort: page,
      onPortClosed: () => {},
      onStatusReport: undefined,
      onLastScreen: undefined,
    });
    const [pty] = ptys.spawned;
    for (const length of [
      FLOW_LIMITS.inFlightPerTerminal,
      FLOW_LIMITS.pauseAbove + 1,
    ]) {
      pty?.emit("x".repeat(length));
      await eventLoopTurn();
    }
    expect(pty?.paused).toBe(true);
    Object.assign(pty ?? {}, { resume: failToServe });

    expect(() => {
      page.emit("message", { data: FLOW_LIMITS.inFlightPerTerminal });
    }).toThrow("the terminal broke");
    expect(logger.entries).toEqual([]);
  });

  it("lets an error through when a request of the host fails past the program's terminal", () => {
    const link = emittingPort();
    const screens = new FakePtyScreenAdapter();
    void new PtyRunnerService(ptys, screens, logger).serve(link);
    link.emit("message", {
      data: { ...spawnRequest("request-1"), withPort: false },
    });
    Object.assign(screens.opened[0] ?? {}, { write: failToServe });

    expect(() => {
      link.emit("message", {
        data: {
          type: "resize",
          terminalId: "terminal-1",
          size: { cols: 100, rows: 30 },
        },
      });
    }).toThrow("the terminal broke");
    expect(logger.entries).toEqual([]);
  });

  it("refuses a spawn that carries no terminal port", async () => {
    postMessagePortMessage(host, spawnRequest("request-1"));

    await vi.waitFor(() => {
      expect(replies).toEqual([
        {
          type: "spawn-failed",
          requestId: "request-1",
          error: "the spawn request carried no terminal port",
        },
      ]);
    });
  });

  it("logs and ignores what is not a host request, and a request for no pty", async () => {
    postMessagePortMessage(host, {
      type: "resize",
      terminalId: "unknown",
      size: { cols: 1, rows: 1 },
    });
    postMessagePortMessage(host, SECRET);

    await vi.waitFor(() => {
      expect(logger.entries).toEqual([
        expect.objectContaining({
          message: "pty process message refused",
          fields: { kind: "string" },
        }),
      ]);
    });
    expect(JSON.stringify(logger.entries)).not.toContain(SECRET);
    expect(replies).toEqual([]);
  });
});

const WINDOW = 131_072;
const ABOVE_PAUSE = 100_001;
const RESUME_BELOW = 5_000;
const TERMINALS_IN_THE_TOTAL = 64;

function firstOf<T>(items: T[]): T {
  const [first] = items;
  if (first === undefined) {
    throw new Error("no terminal was opened");
  }
  return first;
}

function charsIn(frames: unknown[]): number {
  return frames.reduce<number>(
    (total, frame) => total + (typeof frame === "string" ? frame.length : 0),
    0,
  );
}

describe("PtyRunnerService holding output the page has not read", () => {
  let ptys: FakePtyAdapter;
  let logger: FakeLoggerAdapter;
  let runner: PtyRunnerService;
  const pages: MessagePort[] = [];

  beforeEach(() => {
    ptys = new FakePtyAdapter();
    logger = new FakeLoggerAdapter();
    runner = new PtyRunnerService(ptys, new FakePtyScreenAdapter(), logger);
  });

  afterEach(() => {
    for (const page of pages.splice(0)) {
      page.close();
    }
  });

  function open(): { pty: FakePty; page: MessagePort; frames: unknown[] } {
    const channel = new MessageChannel();
    const frames: unknown[] = [];
    channel.port1.on("message", (frame: unknown) => {
      frames.push(frame);
    });
    pages.push(channel.port1);
    runner.run({
      terminalId: `terminal-${String(pages.length)}`,
      terminalPort: channel.port2,
      command: "/bin/cat",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: 24 },
      onPortClosed: () => {},
    });
    const pty = ptys.spawned.at(-1);
    if (pty === undefined) {
      throw new Error("no pty was spawned");
    }
    return { pty, page: channel.port1, frames };
  }

  it("sends at most 131,072 chars the page has not acknowledged, and pauses the program once more than 100,000 wait beyond them", async () => {
    const { pty, frames } = open();

    pty.emit("a".repeat(WINDOW));
    await portsSettled();
    pty.emit("b".repeat(ABOVE_PAUSE - 1));
    await portsSettled();
    expect(pty.paused).toBe(false);
    pty.emit("c");
    await portsSettled();

    expect(pty.paused).toBe(true);
    expect(charsIn(frames)).toBe(WINDOW);
  });

  it("sends what waited, in order, and resumes the program as the page acknowledges", async () => {
    const { pty, page, frames } = open();
    pty.emit("a".repeat(WINDOW));
    pty.emit("b".repeat(ABOVE_PAUSE));
    pty.emit("tail");
    await portsSettled();

    postMessagePortMessage(page, WINDOW);

    await vi.waitFor(() => {
      expect(pty.paused).toBe(false);
    });
    await vi.waitFor(() => {
      expect(charsIn(frames)).toBe(WINDOW + ABOVE_PAUSE + "tail".length);
    });
    expect(frames.join("")).toBe(
      `${"a".repeat(WINDOW)}${"b".repeat(ABOVE_PAUSE)}tail`,
    );
  });

  it("bounds an acknowledgement larger than what was sent", async () => {
    const { pty, page, frames } = open();
    pty.emit("a".repeat(WINDOW + 10));
    await portsSettled();

    postMessagePortMessage(page, Number.MAX_SAFE_INTEGER);
    await vi.waitFor(() => {
      expect(charsIn(frames)).toBe(WINDOW + 10);
    });
    pty.emit("b".repeat(WINDOW + 10));
    await portsSettled();

    expect(charsIn(frames)).toBe(WINDOW + WINDOW);
  });

  it("refuses an acknowledgement that is not a whole count of zero or more", async () => {
    const { pty, page, frames } = open();
    pty.emit("a".repeat(WINDOW + 10));
    await portsSettled();

    postMessagePortMessage(page, Number.POSITIVE_INFINITY);
    postMessagePortMessage(page, Number.NaN);
    postMessagePortMessage(page, 4.5);
    postMessagePortMessage(page, -4);
    postMessagePortMessage(page, 2 ** 53);
    await vi.waitFor(() => {
      expect(logger.entries).toHaveLength(5);
    });

    expect(charsIn(frames)).toBe(WINDOW);
    expect(pty.written).toEqual([]);
  });

  it("does nothing with an acknowledgement lower than the last one", async () => {
    const { pty, page, frames } = open();
    pty.emit("a".repeat(WINDOW));
    pty.emit("b".repeat(100));
    await portsSettled();
    postMessagePortMessage(page, 60);
    await vi.waitFor(() => {
      expect(charsIn(frames)).toBe(WINDOW + 60);
    });

    postMessagePortMessage(page, 10);
    postMessagePortMessage(page, 60);
    await portsSettled();

    expect(charsIn(frames)).toBe(WINDOW + 60);
    expect(logger.entries).toEqual([]);
  });

  it("keeps the program paused while between 5,000 and 100,000 chars wait, and resumes it under 5,000", async () => {
    const { pty, page } = open();
    pty.emit("a".repeat(WINDOW));
    pty.emit("b".repeat(ABOVE_PAUSE));
    await portsSettled();
    expect(pty.paused).toBe(true);

    postMessagePortMessage(page, ABOVE_PAUSE - RESUME_BELOW);
    await portsSettled();
    expect(pty.paused).toBe(true);

    postMessagePortMessage(page, ABOVE_PAUSE - RESUME_BELOW + 1);
    await vi.waitFor(() => {
      expect(pty.paused).toBe(false);
    });
  });

  it("never sends half of a surrogate pair split across two outputs", async () => {
    const { pty, page, frames } = open();
    pty.emit("a".repeat(WINDOW));
    pty.emit("ab\uD83D");
    pty.emit("\uDE00cd");
    await portsSettled();

    postMessagePortMessage(page, 3);
    await portsSettled();
    postMessagePortMessage(page, 6);

    await vi.waitFor(() => {
      expect(frames.slice(1)).toEqual(["ab", "\u{1F600}cd"]);
    });
  });

  it("shares 8,388,608 chars in flight between all its terminals", async () => {
    const full = Array.from({ length: TERMINALS_IN_THE_TOTAL }, () => open());
    for (const { pty } of full) {
      pty.emit("a".repeat(WINDOW));
    }
    const last = open();
    last.pty.emit("waits");
    await portsSettled();
    expect(charsIn(last.frames)).toBe(0);

    postMessagePortMessage(firstOf(full).page, WINDOW);

    await vi.waitFor(() => {
      expect(last.frames).toEqual(["waits"]);
    });
  });

  it("keeps output past the window after the program exits, and sends the exit frame once all of it is sent", async () => {
    const { pty, page, frames } = open();
    pty.emit("a".repeat(WINDOW));
    pty.emit("b".repeat(ABOVE_PAUSE));
    pty.emit("last words");
    await portsSettled();
    expect(pty.paused).toBe(true);

    pty.exit({ code: 0, signal: null, error: null });
    await portsSettled();
    expect(charsIn(frames)).toBe(WINDOW);
    expect(frames).not.toContainEqual({ exit: { code: 0, signal: null } });

    postMessagePortMessage(page, WINDOW);

    await vi.waitFor(() => {
      expect(frames.at(-1)).toEqual({ exit: { code: 0, signal: null } });
    });
    expect(frames.slice(0, -1).join("")).toBe(
      `${"a".repeat(WINDOW)}${"b".repeat(ABOVE_PAUSE)}last words`,
    );
  });

  it("wakes a terminal held back only by the 8,388,608 chars in flight once the page read what an exited program printed", async () => {
    const full = Array.from({ length: TERMINALS_IN_THE_TOTAL }, () => open());
    for (const { pty } of full) {
      pty.emit("a".repeat(WINDOW));
    }
    const waiting = open();
    waiting.pty.emit("w".repeat(ABOVE_PAUSE));
    await portsSettled();
    expect(waiting.pty.paused).toBe(true);
    const ended = firstOf(full);
    let endedClosed = false;
    ended.page.on("close", () => {
      endedClosed = true;
    });

    ended.pty.exit({ code: 0, signal: null, error: null });
    await vi.waitFor(() => {
      expect(ended.frames.at(-1)).toEqual({ exit: { code: 0, signal: null } });
    });
    await portsSettled();
    expect(charsIn(waiting.frames)).toBe(0);
    expect(endedClosed).toBe(false);

    postMessagePortMessage(ended.page, WINDOW);

    await vi.waitFor(() => {
      expect(charsIn(waiting.frames)).toBe(ABOVE_PAUSE);
    });
    expect(waiting.pty.paused).toBe(false);
    await vi.waitFor(() => {
      expect(endedClosed).toBe(true);
    });
  });

  it("frees the share of a terminal whose page port closed, sends it nothing more, and never pauses its program for the page", async () => {
    const full = Array.from({ length: TERMINALS_IN_THE_TOTAL }, () => open());
    for (const { pty } of full) {
      pty.emit("a".repeat(WINDOW));
    }
    const waiting = open();
    waiting.pty.emit("w".repeat(ABOVE_PAUSE));
    await portsSettled();
    const gone = firstOf(full);

    gone.page.close();

    await vi.waitFor(() => {
      expect(charsIn(waiting.frames)).toBe(ABOVE_PAUSE);
    });
    expect(waiting.pty.paused).toBe(false);
    gone.pty.emit("z".repeat(WINDOW + ABOVE_PAUSE));
    const next = open();
    next.pty.emit("n".repeat(WINDOW - ABOVE_PAUSE));
    await vi.waitFor(() => {
      expect(charsIn(next.frames)).toBe(WINDOW - ABOVE_PAUSE);
    });
    await portsSettled();
    expect(gone.pty.paused).toBe(false);
  });

  it("ignores output that comes after the program exited", async () => {
    const { pty, page, frames } = open();
    pty.emit("a".repeat(WINDOW));
    pty.emit("tail");
    pty.exit({ code: 0, signal: null, error: null });
    await portsSettled();

    pty.emit("late");
    postMessagePortMessage(page, WINDOW);

    await vi.waitFor(() => {
      expect(frames.at(-1)).toEqual({ exit: { code: 0, signal: null } });
    });
    expect(frames.slice(1)).toEqual([
      "tail",
      { exit: { code: 0, signal: null } },
    ]);
  });
});

const HIDE = { visible: false };
const SHOW = { visible: true };

function snapshotsIn(frames: unknown[]): string[] {
  return frames.flatMap((frame) => {
    const snapshot: unknown =
      typeof frame === "object" && frame !== null
        ? Reflect.get(frame, "snapshot")
        : undefined;
    return typeof snapshot === "string" ? [snapshot] : [];
  });
}

function written(terminal: Terminal, text: string): Promise<void> {
  return new Promise((resolve) => {
    terminal.write(text, resolve);
  });
}

describe("PtyRunnerService keeping the screen of a hidden terminal", () => {
  let ptys: FakePtyAdapter;
  let screens: FakePtyScreenAdapter;
  let logger: FakeLoggerAdapter;
  let pages: MessagePort[];

  beforeEach(() => {
    ptys = new FakePtyAdapter();
    screens = new FakePtyScreenAdapter();
    logger = new FakeLoggerAdapter();
    pages = [];
  });

  afterEach(() => {
    for (const page of pages.splice(0)) {
      page.close();
    }
  });

  function open(screenPort: PtyScreenPort = screens): {
    pty: FakePty;
    page: MessagePort;
    frames: unknown[];
    spawned: SpawnedPty;
    closed: () => boolean;
  } {
    const channel = new MessageChannel();
    const frames: unknown[] = [];
    let closed = false;
    channel.port1.on("message", (frame: unknown) => {
      frames.push(frame);
    });
    channel.port1.on("close", () => {
      closed = true;
    });
    pages.push(channel.port1);
    const spawned = new PtyRunnerService(ptys, screenPort, logger).run({
      terminalId: "terminal-1",
      terminalPort: channel.port2,
      command: "/bin/cat",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: 24 },
      onPortClosed: () => {},
    });
    const pty = ptys.spawned.at(-1);
    if (pty === undefined) {
      throw new Error("no pty was spawned");
    }
    return { pty, page: channel.port1, frames, spawned, closed: () => closed };
  }

  function screen(): FakePtyScreen {
    const opened = screens.opened.at(-1);
    if (opened === undefined) {
      throw new Error("no screen was opened");
    }
    return opened;
  }

  it("sends nothing while hidden, and the page never holds the program back", async () => {
    const { pty, page, frames } = open();
    postMessagePortMessage(page, HIDE);
    await portsSettled();

    pty.emit("a".repeat(WINDOW + ABOVE_PAUSE));
    await portsSettled();

    expect(frames).toEqual([]);
    expect(pty.paused).toBe(false);
    expect(screen().text()).toContain("a".repeat(WINDOW + ABOVE_PAUSE));
  });

  it("pauses a hidden program while its screen falls behind, and resumes it once the screen read", async () => {
    const { pty, page } = open();
    postMessagePortMessage(page, HIDE);
    await portsSettled();
    screen().parseLater = true;

    pty.emit("a".repeat(ABOVE_PAUSE));
    expect(pty.paused).toBe(true);
    screen().parseAll();

    expect(pty.paused).toBe(false);
  });

  it("answers a show with the snapshot, then sends what the program prints, without losing or doubling any of it", async () => {
    const { pty, page, frames } = open();
    pty.emit("before\n");
    postMessagePortMessage(page, HIDE);
    await portsSettled();
    pty.emit("while hidden\n");
    await portsSettled();
    screen().parseLater = true;

    postMessagePortMessage(page, SHOW);
    await vi.waitFor(() => {
      expect(screen().unparsed).toHaveLength(1);
    });
    pty.emit("during the snapshot\n");
    screen().parseAll();
    await vi.waitFor(() => {
      expect(frames).toHaveLength(3);
    });
    pty.emit("live\n");

    await vi.waitFor(() => {
      expect(frames).toEqual([
        "before\n",
        { snapshot: "before\nwhile hidden\n" },
        "during the snapshot\n",
        "live\n",
      ]);
    });
    expect(screen().text()).toBe(
      "before\nwhile hidden\nduring the snapshot\nlive\n",
    );
  });

  it("serializes a long screen in several turns into one snapshot", async () => {
    const { pty, page, frames } = open();
    const lines = Array.from(
      { length: 2000 },
      (_, index) => `line ${String(index)}\n`,
    ).join("");
    pty.emit(lines);
    await portsSettled();

    postMessagePortMessage(page, SHOW);

    await vi.waitFor(() => {
      expect(snapshotsIn(frames)).toEqual([lines]);
    });
  });

  it("starts a snapshot again at the new size when resized during one", async () => {
    const { pty, page, frames, spawned } = open();
    pty.emit("before\n");
    await portsSettled();
    screen().parseLater = true;
    postMessagePortMessage(page, SHOW);
    await vi.waitFor(() => {
      expect(screen().unparsed).toHaveLength(1);
    });
    pty.emit("held\n");

    spawned.resize({ cols: 100, rows: 30 });
    screen().parseAll();

    await vi.waitFor(() => {
      expect(snapshotsIn(frames)).toEqual(["before\nheld\n"]);
    });
    expect(screen().size).toEqual({ cols: 100, rows: 30 });
    expect(pty.size).toEqual({ cols: 100, rows: 30 });
  });

  it("drops a snapshot the page hid again before it was sent, and keeps what was printed meanwhile", async () => {
    const { pty, page, frames } = open();
    screen().parseLater = true;
    postMessagePortMessage(page, SHOW);
    await vi.waitFor(() => {
      expect(screen().unparsed).toHaveLength(1);
    });
    pty.emit("held\n");

    postMessagePortMessage(page, HIDE);
    await portsSettled();
    screen().parseAll();
    await portsSettled();

    expect(frames).toEqual([]);
    expect(screen().text()).toBe("held\n");
  });

  it("tells a hidden page the program exited, and closes the port after the snapshot that shows its end", async () => {
    const { pty, page, frames, closed } = open();
    postMessagePortMessage(page, HIDE);
    await portsSettled();
    pty.emit("last words\n");

    pty.exit({ code: 0, signal: null, error: null });
    await vi.waitFor(() => {
      expect(frames).toEqual([{ exit: { code: 0, signal: null } }]);
    });
    expect(closed()).toBe(false);
    postMessagePortMessage(page, SHOW);

    await vi.waitFor(() => {
      expect(closed()).toBe(true);
    });
    expect(frames).toEqual([
      { exit: { code: 0, signal: null } },
      { snapshot: "last words\n" },
    ]);
    expect(screen().disposed).toBe(true);
  });

  it("sends the exit frame after what was printed during a snapshot", async () => {
    const { pty, page, frames } = open();
    screen().parseLater = true;
    postMessagePortMessage(page, SHOW);
    await vi.waitFor(() => {
      expect(screen().unparsed).toHaveLength(1);
    });
    pty.emit("bye\n");
    pty.exit({ code: 0, signal: null, error: null });
    await portsSettled();

    screen().parseAll();

    await vi.waitFor(() => {
      expect(frames).toEqual([
        { snapshot: "" },
        "bye\n",
        { exit: { code: 0, signal: null } },
      ]);
    });
  });

  it("resizes the screen only once it parsed what the program printed at the old size", async () => {
    const { pty, spawned } = open();
    screen().parseLater = true;
    pty.emit("printed at 80 columns\n");

    spawned.resize({ cols: 100, rows: 30 });

    expect(screen().size).toEqual({ cols: 80, rows: 24 });
    screen().parseAll();
    expect(screen().size).toEqual({ cols: 100, rows: 30 });
  });

  it("resizes a hidden terminal without sending it a snapshot", async () => {
    const { pty, page, frames, spawned } = open();
    postMessagePortMessage(page, HIDE);
    await portsSettled();
    pty.emit("hidden\n");

    spawned.resize({ cols: 100, rows: 30 });
    await portsSettled();

    expect(frames).toEqual([]);
    expect(pty.size).toEqual({ cols: 100, rows: 30 });
    expect(screen().size).toEqual({ cols: 100, rows: 30 });
  });

  it("ignores a show while a snapshot is being taken", async () => {
    const { page, frames } = open();
    screen().parseLater = true;
    postMessagePortMessage(page, SHOW);
    await vi.waitFor(() => {
      expect(screen().unparsed).toHaveLength(1);
    });

    postMessagePortMessage(page, SHOW);
    await portsSettled();

    expect(screen().unparsed).toHaveLength(1);
    screen().parseAll();
    await vi.waitFor(() => {
      expect(snapshotsIn(frames)).toHaveLength(1);
    });
  });

  it("drops what waited for the window when an already shown terminal is shown again, since the snapshot holds it", async () => {
    const { pty, page, frames } = open();
    pty.emit("a".repeat(WINDOW + RESUME_BELOW));
    await vi.waitFor(() => {
      expect(charsIn(frames)).toBe(WINDOW);
    });
    screen().parseLater = true;

    postMessagePortMessage(page, SHOW);
    await vi.waitFor(() => {
      expect(screen().unparsed).toHaveLength(1);
    });
    postMessagePortMessage(page, WINDOW);
    await portsSettled();
    screen().parseAll();
    await vi.waitFor(() => {
      expect(snapshotsIn(frames)).toHaveLength(1);
    });

    expect(charsIn(frames)).toBe(WINDOW);
    expect(snapshotsIn(frames)).toEqual(["a".repeat(WINDOW + RESUME_BELOW)]);
  });

  it("gives up a snapshot whose port closed, and puts what was held on the screen at once", async () => {
    const { pty, page, frames } = open();
    screen().parseLater = true;
    postMessagePortMessage(page, SHOW);
    await vi.waitFor(() => {
      expect(screen().unparsed).toHaveLength(1);
    });
    pty.emit("held\n");

    page.close();
    await portsSettled();

    expect(screen().text()).toBe("held\n");
    screen().parseAll();
    await portsSettled();
    expect(frames).toEqual([]);
  });

  it("refuses a visibility frame that is not a boolean", async () => {
    const { page, frames } = open();

    postMessagePortMessage(page, { visible: "yes" });

    await vi.waitFor(() => {
      expect(logger.entries).toHaveLength(1);
    });
    expect(frames).toEqual([]);
  });

  it("lets go of the screen once the port closed and the program ended", async () => {
    const { pty, page } = open();

    page.close();
    pty.exit({ code: 0, signal: null, error: null });

    await vi.waitFor(() => {
      expect(screen().disposed).toBe(true);
    });
  });

  it("never shows a sequence cut between two outputs as text", async () => {
    const { pty, page, frames } = open(new XtermPtyScreenAdapter());
    pty.emit("ok\r\n\u001B[0m     \u001B[38;5;3");
    postMessagePortMessage(page, HIDE);
    await portsSettled();
    postMessagePortMessage(page, SHOW);
    await vi.waitFor(() => {
      expect(snapshotsIn(frames)).toHaveLength(1);
    });
    pty.emit("4m✓ done\r\n");
    await vi.waitFor(() => {
      expect(frames.at(-1)).toBe("4m✓ done\r\n");
    });

    const replica = new Terminal({
      cols: 80,
      rows: 24,
      allowProposedApi: true,
    });
    for (const frame of frames.slice(1)) {
      const text =
        typeof frame === "string" ? frame : (snapshotsIn([frame])[0] ?? "");
      await written(replica, text);
    }

    const line = replica.buffer.active.getLine(1);
    expect(line?.translateToString(true)).toBe("     ✓ done");
    expect(line?.getCell(5)?.getFgColor()).toBe(34);
    replica.dispose();
  });
});

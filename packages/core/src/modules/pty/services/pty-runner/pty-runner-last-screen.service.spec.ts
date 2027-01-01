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
import {
  LAST_SCREEN_AT_LATEST_MS,
  LAST_SCREEN_QUIET_MS,
} from "@repo/core/modules/pty/services/pty-runner/pty-last-screen.service";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { portsSettled } from "@repo/core/test-utils/ports-settled";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const EXIT = { code: 0, signal: null, error: null };

function immediately(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe("PtyRunnerService handing over the last screen of a program", () => {
  let ptys: FakePtyAdapter;
  let screens: FakePtyScreenAdapter;
  let pages: MessagePort[];

  beforeEach(() => {
    ptys = new FakePtyAdapter();
    screens = new FakePtyScreenAdapter();
    pages = [];
  });

  afterEach(() => {
    for (const page of pages.splice(0)) {
      page.close();
    }
  });

  function open(onLastScreen?: (screen: string) => void): {
    pty: FakePty;
    page: MessagePort;
    screen: FakePtyScreen;
    spawned: SpawnedPty;
  } {
    const channel = new MessageChannel();
    pages.push(channel.port1);
    const spawned = new PtyRunnerService(
      ptys,
      screens,
      new FakeLoggerAdapter(),
    ).run({
      terminalId: "terminal-1",
      terminalPort: channel.port2,
      command: "claude",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: 3 },
      onPortClosed: () => {},
      onLastScreen,
    });
    const pty = ptys.spawned.at(-1);
    const screen = screens.opened.at(-1);
    if (pty === undefined || screen === undefined) {
      throw new Error("no pty was spawned");
    }
    return { pty, page: channel.port1, screen, spawned };
  }

  it("hands over the visible rows once the screen parsed the last output, before it says the program exited", async () => {
    const events: string[] = [];
    const { pty, screen, spawned } = open((last) => {
      events.push(`screen: ${last}`);
    });
    void spawned.exited.then(() => {
      events.push("exited");
    });
    screen.parseLater = true;

    pty.emit("one\ntwo\nthree\nlast words");
    pty.exit(EXIT);
    await portsSettled();

    expect(events).toEqual([]);
    screen.parseAll();
    await vi.waitFor(() => {
      expect(events).toEqual(["screen: two\nthree\nlast words", "exited"]);
    });
  });

  it("keeps the screen until its last screen is handed over, even once the page let go of it", async () => {
    const { pty, page, screen } = open(() => {});
    screen.parseLater = true;
    pty.emit("bye");

    page.close();
    pty.exit(EXIT);
    await portsSettled();

    expect(screen.disposed).toBe(false);
    screen.parseAll();
    await vi.waitFor(() => {
      expect(screen.disposed).toBe(true);
    });
  });

  it("hands over what the program printed while a snapshot was being taken when it exited", async () => {
    const screensHanded: string[] = [];
    const { pty, page, screen, spawned } = open((last) => {
      screensHanded.push(last);
    });
    screen.parseLater = true;
    postMessagePortMessage(page, { visible: true });
    await vi.waitFor(() => {
      expect(screen.unparsed).toHaveLength(1);
    });

    pty.emit("printed during the snapshot");
    pty.exit(EXIT);
    await portsSettled();
    screen.parseAll();

    await expect(spawned.exited).resolves.toEqual(EXIT);
    expect(screensHanded).toEqual(["printed during the snapshot"]);
  });

  it("hands over the screen of a program that still runs once it is quiet, so it outlives a brutal stop, and not again while nothing changed", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
    });
    try {
      const handed: string[] = [];
      const { pty } = open((last) => {
        handed.push(last);
      });
      pty.emit("thinking");
      vi.advanceTimersByTime(LAST_SCREEN_QUIET_MS - 1);
      pty.emit(" harder");
      vi.advanceTimersByTime(LAST_SCREEN_QUIET_MS - 1);
      await immediately();
      expect(handed).toEqual([]);

      vi.advanceTimersByTime(1);
      await immediately();
      expect(handed).toEqual(["thinking harder"]);

      pty.emit("");
      vi.advanceTimersByTime(LAST_SCREEN_AT_LATEST_MS);
      await immediately();
      expect(handed).toEqual(["thinking harder"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands over the screen of a program that never goes quiet at regular times", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
    });
    try {
      const handed: string[] = [];
      const { pty } = open((last) => {
        handed.push(last);
      });
      for (let at = 0; at < LAST_SCREEN_AT_LATEST_MS; at += 100) {
        pty.emit(".");
        vi.advanceTimersByTime(100);
      }
      await immediately();

      expect(handed).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands over the screen before a stop, then neither shows the page what the program writes as it ends nor types to it", async () => {
    const handed: string[] = [];
    const { pty, page, screen, spawned } = open((last) => {
      handed.push(last);
    });
    const frames: unknown[] = [];
    page.on("message", (frame: unknown) => {
      frames.push(frame);
    });
    pty.emit("the answer");
    pty.pause();

    await spawned.beforeStop();
    postMessagePortMessage(page, "\u001B[I");
    pty.emit("Resume this session with:");
    await portsSettled();

    expect(pty.paused).toBe(false);
    expect(pty.written).toEqual([]);
    expect(screen.text()).toBe("the answer");
    expect(frames).toEqual(["the answer"]);

    postMessagePortMessage(page, { visible: true });
    await portsSettled();
    expect(frames.slice(1)).toEqual([{ snapshot: "the answer" }]);

    pty.exit(EXIT);
    await expect(spawned.exited).resolves.toEqual(EXIT);
    await portsSettled();
    expect(frames.at(-1)).toEqual({ exit: { code: 0, signal: null } });
    expect(handed).toEqual(["the answer"]);
  });

  it("hands over before a stop the whole of a drawing whose end was still to come", async () => {
    const handed: string[] = [];
    const { pty, spawned } = open((last) => {
      handed.push(last);
    });
    pty.emit("the ans");

    const stopping = spawned.beforeStop();
    pty.emit("wer");
    await stopping;

    expect(handed).toEqual(["the answer"]);
  });

  it("hands over before a stop what the program printed while a snapshot was being taken, and still sends the page its snapshot", async () => {
    const handed: string[] = [];
    const { pty, page, screen, spawned } = open((last) => {
      handed.push(last);
    });
    const frames: unknown[] = [];
    page.on("message", (frame: unknown) => {
      frames.push(frame);
    });
    screen.parseLater = true;
    postMessagePortMessage(page, { visible: true });
    await vi.waitFor(() => {
      expect(screen.unparsed).toHaveLength(1);
    });
    pty.emit("printed during the snapshot");

    const stopping = spawned.beforeStop();
    await vi.waitFor(() => {
      expect(screen.unparsed.length).toBeGreaterThan(1);
    });
    screen.parseAll();
    await stopping;
    await portsSettled();

    expect(handed).toEqual(["printed during the snapshot"]);
    expect(frames).toEqual([{ snapshot: "printed during the snapshot" }]);
  });

  it("keeps the page following a program no one asked the last screen of, until it exits", async () => {
    const { pty, page, spawned } = open();
    const frames: unknown[] = [];
    page.on("message", (frame: unknown) => {
      frames.push(frame);
    });

    await spawned.beforeStop();
    pty.emit("logout");
    await portsSettled();

    expect(frames).toEqual(["logout"]);
  });

  it("hands over nothing for a program that showed nothing, so the screen kept before stays", async () => {
    const handed: string[] = [];
    const { pty, spawned } = open((last) => {
      handed.push(last);
    });

    pty.exit(EXIT);

    await expect(spawned.exited).resolves.toEqual(EXIT);
    expect(handed).toEqual([]);
  });

  it("hands over nothing, and says the exit at once, when no one asked for the last screen", async () => {
    const { pty, screen, spawned } = open();
    screen.parseLater = true;
    pty.emit("unread");

    pty.exit(EXIT);

    await expect(spawned.exited).resolves.toEqual(EXIT);
    expect(screen.unparsed).toHaveLength(1);
  });
});

describe("PtyRunnerService serving the last screen on the host's channel", () => {
  const opened: MessagePort[] = [];

  afterEach(() => {
    for (const port of opened.splice(0)) {
      port.close();
    }
  });

  it("posts the last screen of a pty that asks for it before its exit", async () => {
    const link = new MessageChannel();
    const page = new MessageChannel();
    opened.push(link.port1, page.port1);
    const replies: unknown[] = [];
    link.port1.on("message", (reply: unknown) => {
      replies.push(reply);
    });
    const ptys = new FakePtyAdapter();
    void new PtyRunnerService(
      ptys,
      new FakePtyScreenAdapter(),
      new FakeLoggerAdapter(),
    ).serve(link.port2);

    postMessagePortMessage(
      link.port1,
      {
        type: "spawn",
        requestId: "request-1",
        terminalId: "terminal-1",
        withPort: true,
        spawn: {
          command: "claude",
          args: [],
          cwd: "/",
          env: {},
          size: { cols: 80, rows: 24 },
          statusReports: false,
          lastScreen: true,
        },
      },
      [page.port2],
    );
    await vi.waitFor(() => {
      expect(ptys.spawned).toHaveLength(1);
    });
    ptys.spawned[0]?.emit("goodbye");
    ptys.spawned[0]?.exit(EXIT);

    await vi.waitFor(() => {
      expect(replies.slice(1)).toEqual([
        { type: "last-screen", terminalId: "terminal-1", screen: "goodbye" },
        { type: "exited", terminalId: "terminal-1", exit: EXIT },
      ]);
    });
  });
});

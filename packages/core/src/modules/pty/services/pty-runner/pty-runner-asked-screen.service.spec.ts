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
  ASKED_SCREEN_AT_LATEST_MS,
  ASKED_SCREEN_QUIET_MS,
} from "@repo/core/modules/pty/services/pty-runner/pty-last-screen.service";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { pause } from "@repo/core/test-utils/terminal-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const EXIT = { code: 0, signal: null, error: null };
const EARLY_TIMER_MS = 2;
const MORE_THAN_THE_PAGE_TAKES = "x".repeat(300_000);

interface Opened {
  readonly pty: FakePty;
  readonly page: MessagePort;
  readonly screen: FakePtyScreen;
  readonly spawned: SpawnedPty;
}

describe("PtyRunnerService asked for the last screen of a program that runs", () => {
  const ports: MessagePort[] = [];

  afterEach(() => {
    for (const port of ports.splice(0)) {
      port.close();
    }
  });

  function open(onLastScreen?: (screen: string) => void): Opened {
    const ptys = new FakePtyAdapter();
    const screens = new FakePtyScreenAdapter();
    const channel = new MessageChannel();
    ports.push(channel.port1);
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
    const [pty] = ptys.spawned;
    const [screen] = screens.opened;
    if (pty === undefined || screen === undefined) {
      throw new Error("no pty was spawned");
    }
    return { pty, page: channel.port1, screen, spawned };
  }

  it("hands it over before it answers, once the program stayed quiet from the moment it was asked", async () => {
    const handed: string[] = [];
    const { pty, spawned } = open((last) => {
      handed.push(last);
    });
    pty.emit("the answer");
    const askedAt = performance.now();

    await expect(spawned.handOverScreen()).resolves.toBe(true);

    expect(handed).toEqual(["the answer"]);
    expect(performance.now() - askedAt).toBeGreaterThanOrEqual(
      ASKED_SCREEN_QUIET_MS - EARLY_TIMER_MS,
    );
  });

  it("waits for what the program still prints, a second of it included", async () => {
    const handed: string[] = [];
    const { pty, spawned } = open((last) => {
      handed.push(last);
    });
    pty.emit("the answer");

    const asked = spawned.handOverScreen();
    for (let part = 1; part <= 10; part += 1) {
      await pause(100);
      pty.emit(`,${String(part)}`);
    }
    await asked;

    expect(handed).toEqual(["the answer,1,2,3,4,5,6,7,8,9,10"]);
  });

  it("waits for a program that draws its answer only 400 ms after it was asked", async () => {
    const handed: string[] = [];
    const { pty, spawned } = open((last) => {
      handed.push(last);
    });

    const asked = spawned.handOverScreen();
    await pause(400);
    pty.emit("the answer");
    await asked;

    expect(handed).toEqual(["the answer"]);
  });

  it("hands over what there is when the program never goes quiet", async () => {
    const handed: string[] = [];
    const { pty, spawned } = open((last) => {
      handed.push(last);
    });
    pty.emit("the answer");
    const spinner = setInterval(() => {
      pty.emit(".");
    }, 20);
    const askedAt = performance.now();

    try {
      await expect(spawned.handOverScreen()).resolves.toBe(true);
    } finally {
      clearInterval(spinner);
    }

    expect(performance.now() - askedAt).toBeGreaterThanOrEqual(
      ASKED_SCREEN_AT_LATEST_MS - EARLY_TIMER_MS,
    );
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatch(/^the answer\.{5,}$/u);
  });

  it("does not take a program held back by a slow page for a quiet one", async () => {
    const { pty, page, spawned } = open(() => {});
    pty.emit(MORE_THAN_THE_PAGE_TAKES);
    expect(pty.paused).toBe(true);
    const answered = vi.fn();

    const asked = spawned.handOverScreen().then(answered);
    await pause(ASKED_SCREEN_QUIET_MS * 2);
    expect(answered).not.toHaveBeenCalled();
    page.start();
    for (const read of [131_072, 262_144, 300_000]) {
      postMessagePortMessage(page, read);
    }
    await asked;

    expect(pty.paused).toBe(false);
  });

  it("holds what the program printed while the page was sent a snapshot", async () => {
    const handed: string[] = [];
    const { pty, page, screen, spawned } = open((last) => {
      handed.push(last);
    });
    screen.parseLater = true;
    postMessagePortMessage(page, { visible: true });
    await vi.waitFor(() => {
      expect(screen.unparsed).toHaveLength(1);
    });
    pty.emit("printed during the snapshot");

    const asked = spawned.handOverScreen();
    await pause(ASKED_SCREEN_QUIET_MS + 50);
    expect(handed).toEqual([]);
    screen.parseAll();
    await asked;

    expect(handed).toEqual(["printed during the snapshot"]);
  });

  it("answers ten at once, and hands the same screen over once", async () => {
    const handed: string[] = [];
    const { pty, spawned } = open((last) => {
      handed.push(last);
    });
    pty.emit("the answer");

    await expect(
      Promise.all(Array.from({ length: 10 }, () => spawned.handOverScreen())),
    ).resolves.toEqual(Array.from({ length: 10 }, () => true));

    expect(handed).toEqual(["the answer"]);
  });

  it("answers with the last words of a program that ends meanwhile, or is stopped", async () => {
    const handed: string[] = [];
    const { pty, spawned } = open((last) => {
      handed.push(last);
    });
    pty.emit("the answer");

    const asked = spawned.handOverScreen();
    await spawned.beforeStop();
    pty.exit(EXIT);

    await expect(asked).resolves.toBe(true);
    await expect(spawned.handOverScreen()).resolves.toBe(true);
    expect(handed).toEqual(["the answer"]);
  });

  it("says no when nobody keeps the last screen of this program", async () => {
    const { pty, spawned } = open();
    pty.emit("logout");

    await expect(spawned.handOverScreen()).resolves.toBe(false);
  });
});

import { EventEmitter } from "node:events";

import {
  HOST_CONNECT,
  HOST_ENV,
  HOST_FATAL,
  HOST_FATAL_REASON,
  HOST_FOLDER_PICKED,
  HOST_KEEP_AWAKE,
  HOST_LOOK_PRESENCE,
  HOST_MIGRATING,
  HOST_NOTIFICATION_PERMISSION,
  HOST_NOTIFICATION_TESTED,
  HOST_NOTIFY,
  HOST_CLEAR_NOTIFICATIONS,
  HOST_OPEN_NOTIFICATION_SETTINGS,
  HOST_PAGE_GONE,
  HOST_PRESENCE_SEEN,
  HOST_TEST_NOTIFICATION,
  HOST_WAKE,
  HOST_PICK_FOLDER,
  HOST_PTY_CHANNEL,
  HOST_READY,
  HOST_CLEAR_PAGE_CACHE,
  HOST_PAGE_CACHE_CLEARED,
  HOST_SECRET_ANSWER,
  HOST_SECRET_REQUEST,
  HOST_SHORTCUT_CHANGES,
  HOST_THEME,
  type HostFatalReason,
  type HostSecretRequest,
} from "@repo/host/host-protocol";
import {
  PTY_PROCESS_CHANNEL,
  PTY_PROCESS_READY,
  PTY_PROCESS_SHUTDOWN,
} from "@repo/host/pty-process-protocol";
import type { LogFields, Logger, LogSink } from "@repo/logging/logger";
import type { MessagePortMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HOST_KILL_TIMEOUT_MS,
  HOST_STOP_TIMEOUT_MS,
  HostSupervisor,
  type HostSupervisorOptions,
  PtyProcessSupervisor,
  type PtyProcessSupervisorOptions,
} from "./host-supervisor.js";
import { DEFAULT_RESTART_POLICY } from "./restart-policy.js";

const pipes = { open: true };

class FakeChild extends EventEmitter {
  public readonly stdout = pipes.open ? new EventEmitter() : null;
  public readonly stderr = pipes.open ? new EventEmitter() : null;
  public readonly postMessage = vi.fn();
  public readonly kill = vi.fn();
  public readonly pid = 4242;

  public constructor(
    public readonly env: Record<string, unknown>,
    public readonly serviceName: string,
  ) {
    super();
  }
}

const forked: FakeChild[] = [];

vi.mock("electron", () => ({
  utilityProcess: {
    fork: (
      ...[, , options]: [
        string,
        string[],
        { env: Record<string, unknown>; serviceName: string },
      ]
    ) => {
      const child = new FakeChild(options.env, options.serviceName);
      forked.push(child);
      return child;
    },
  },
}));

type Entry = { level: string; message: string; fields: LogFields | null };

class RecordingLogger implements Logger {
  public constructor(public readonly entries: Entry[] = []) {}

  public trace(message: string, fields?: LogFields): void {
    this.record("trace", { message, fields: fields ?? null });
  }

  public debug(message: string, fields?: LogFields): void {
    this.record("debug", { message, fields: fields ?? null });
  }

  public info(message: string, fields?: LogFields): void {
    this.record("info", { message, fields: fields ?? null });
  }

  public warn(message: string, fields?: LogFields): void {
    this.record("warn", { message, fields: fields ?? null });
  }

  public error(message: string, fields?: LogFields): void {
    this.record("error", { message, fields: fields ?? null });
  }

  public fatal(message: string, fields?: LogFields): void {
    this.record("fatal", { message, fields: fields ?? null });
  }

  public child(): Logger {
    return this;
  }

  private record(
    level: string,
    { message, fields }: { message: string; fields: LogFields | null },
  ): void {
    this.entries.push({ level, message, fields });
  }
}

const output: LogSink = { write: () => null };

type HostListeners = {
  onReady?: Parameters<HostSupervisor["onReady"]>[0];
  onFatal?: Parameters<HostSupervisor["onFatal"]>[0];
  onLost?: Parameters<HostSupervisor["onLost"]>[0];
  onRestartReady?: Parameters<HostSupervisor["onRestartReady"]>[0];
  onExit?: Parameters<HostSupervisor["onExit"]>[0];
};

function supervisorWith({
  onReady,
  onFatal,
  onLost,
  onRestartReady,
  onExit,
  ...overrides
}: Partial<HostSupervisorOptions> & HostListeners): HostSupervisor {
  const supervisor = new HostSupervisor({
    entry: "host.mjs",
    env: {},
    logger: new RecordingLogger(),
    output,
    run: "run-1",
    policy: DEFAULT_RESTART_POLICY,
    stopTimeoutMs: HOST_STOP_TIMEOUT_MS,
    killTimeoutMs: HOST_KILL_TIMEOUT_MS,
    ...overrides,
  });
  if (onReady) supervisor.onReady(onReady);
  if (onFatal) supervisor.onFatal(onFatal);
  if (onLost) supervisor.onLost(onLost);
  if (onRestartReady) supervisor.onRestartReady(onRestartReady);
  if (onExit) supervisor.onExit(onExit);
  return supervisor;
}

function fail(child: FakeChild | undefined, reason: HostFatalReason): void {
  child?.emit("message", { type: HOST_FATAL, reason, message: "boom" });
  child?.emit("exit", 1);
}

function fakePort(): { port: MessagePortMain; close: () => void } {
  const close = vi.fn();
  const port = { close } as unknown as MessagePortMain;
  return { port, close };
}

async function failInARow(
  count: number,
  reason: HostFatalReason,
): Promise<void> {
  for (let failure = 0; failure < count; failure += 1) {
    fail(forked.at(-1), reason);
    await vi.runAllTimersAsync();
  }
}

describe("HostSupervisor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(process, "kill").mockReturnValue(true);
    forked.splice(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    pipes.open = true;
  });

  it("restarts a host that failed to boot, and tells who listens once the new one is ready", async () => {
    const onRestartReady = vi.fn();
    const supervisor = supervisorWith({ onRestartReady });
    supervisor.start();
    forked[0]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 1 });
    expect(onRestartReady).not.toHaveBeenCalled();

    fail(forked[0], HOST_FATAL_REASON.bootFailed);
    await vi.runAllTimersAsync();
    expect(forked).toHaveLength(2);
    expect(onRestartReady).not.toHaveBeenCalled();

    forked[1]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 2 });

    expect(onRestartReady).toHaveBeenCalledOnce();
  });

  it("reports a database a newer version wrote and stops restarting", async () => {
    const onFatal = vi.fn();
    const supervisor = supervisorWith({ onFatal });
    supervisor.start();

    fail(forked[0], HOST_FATAL_REASON.databaseFromNewerVersion);
    await vi.runAllTimersAsync();

    expect(onFatal).toHaveBeenCalledExactlyOnceWith(
      HOST_FATAL_REASON.databaseFromNewerVersion,
    );
    expect(forked).toHaveLength(1);
  });

  it("reports a disk too full to migrate and stops restarting, since a restart cannot make room", async () => {
    const onFatal = vi.fn();
    const supervisor = supervisorWith({ onFatal });
    supervisor.start();

    fail(forked[0], HOST_FATAL_REASON.diskFull);
    await vi.runAllTimersAsync();

    expect(onFatal).toHaveBeenCalledExactlyOnceWith(HOST_FATAL_REASON.diskFull);
    expect(forked).toHaveLength(1);
    expect(supervisor.isLost()).toBe(false);
  });

  it("logs only the reason of a fatal error, and restarts a host that crashed after it was ready", async () => {
    const logger = new RecordingLogger();
    const onReady = vi.fn();
    const supervisor = supervisorWith({ logger, onReady });
    supervisor.start();
    const child = forked[0];

    child?.emit("message", { type: HOST_READY, bootMs: 12, pid: 4242 });
    fail(child, HOST_FATAL_REASON.crashed);
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.baseDelayMs);

    expect(onReady).toHaveBeenCalledWith(
      expect.objectContaining({ pid: 4242, bootMs: 12, generation: 1 }),
    );
    expect(logger.entries.filter((entry) => entry.level === "error")).toEqual([
      {
        level: "error",
        message: "host reported a fatal error",
        fields: { reason: HOST_FATAL_REASON.crashed, generation: 1 },
      },
    ]);
    expect(forked).toHaveLength(2);
  });

  it("passes the run id and writes the host's output lines to its log", () => {
    const lines: string[] = [];
    const supervisor = supervisorWith({
      output: { write: (line) => lines.push(line) },
    });
    supervisor.start();
    const child = forked[0];

    child?.stdout?.emit("data", Buffer.from('{"msg":"ready"}\npartial'));
    child?.stderr?.emit("data", Buffer.from("Segmentation fault\n"));
    child?.stdout?.emit("end");

    expect(child?.env[HOST_ENV.runId]).toBe("run-1");
    expect(lines.map((line): unknown => JSON.parse(line))).toEqual([
      { msg: "ready" },
      expect.objectContaining({
        level: "warn",
        service: "host",
        run: "run-1",
        msg: "Segmentation fault",
      }),
      expect.objectContaining({ level: "info", msg: "partial" }),
    ]);
  });

  it("gives each host the main process's environment as it is when it starts", async () => {
    const supervisor = supervisorWith({});
    supervisor.start();
    vi.stubEnv("VERDIKT_E2E_LATE", "set after the first host");

    fail(forked[0], HOST_FATAL_REASON.crashed);
    await vi.runAllTimersAsync();
    vi.unstubAllEnvs();

    expect(forked[0]?.env).not.toHaveProperty("VERDIKT_E2E_LATE");
    expect(forked[1]?.env).toHaveProperty("VERDIKT_E2E_LATE");
  });

  it("tells a host it is a restart only once one was ready since the app started", async () => {
    const supervisor = supervisorWith({});
    vi.stubEnv(HOST_ENV.hostStart, "restart");
    supervisor.start();

    fail(forked[0], HOST_FATAL_REASON.bootFailed);
    await vi.runAllTimersAsync();
    forked[1]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 2 });
    fail(forked[1], HOST_FATAL_REASON.crashed);
    await vi.runAllTimersAsync();
    vi.unstubAllEnvs();

    expect(forked.map((child) => child.env[HOST_ENV.hostStart])).toEqual([
      "app",
      "app",
      "restart",
    ]);
  });

  it("gives up and tells the user after five failed starts in a row", async () => {
    const logger = new RecordingLogger();
    const onLost = vi.fn();
    const supervisor = supervisorWith({ logger, onLost });
    supervisor.start();

    await failInARow(5, HOST_FATAL_REASON.bootFailed);

    expect(forked).toHaveLength(5);
    expect(onLost).toHaveBeenCalledOnce();
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        message: "host keeps failing, giving up on restarting it",
      }),
    );
    await vi.runAllTimersAsync();
    expect(forked).toHaveLength(5);
  });

  it("counts failed starts again after a host stayed ready long enough", async () => {
    const onLost = vi.fn();
    const supervisor = supervisorWith({ onLost });
    supervisor.start();

    await failInARow(4, HOST_FATAL_REASON.crashed);
    forked.at(-1)?.emit("message", { type: HOST_READY, bootMs: 1, pid: 1 });
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.stableAfterMs);
    await failInARow(4, HOST_FATAL_REASON.crashed);

    expect(forked).toHaveLength(9);
    expect(onLost).not.toHaveBeenCalled();
  });

  it("does not let a ready host that crashes quickly reset the count", async () => {
    const onLost = vi.fn();
    const supervisor = supervisorWith({ onLost });
    supervisor.start();

    for (let failure = 0; failure < 5; failure += 1) {
      forked.at(-1)?.emit("message", { type: HOST_READY, bootMs: 1, pid: 1 });
      fail(forked.at(-1), HOST_FATAL_REASON.crashed);
      await vi.runAllTimersAsync();
    }

    expect(onLost).toHaveBeenCalledOnce();
    expect(forked).toHaveLength(5);
  });

  it("kills a host that misses the boot deadline with SIGKILL, then restarts it", async () => {
    const logger = new RecordingLogger();
    const onRestartReady = vi.fn();
    const forceKill = vi.spyOn(process, "kill");
    const supervisor = supervisorWith({ logger, onRestartReady });
    supervisor.start();
    const child = forked[0];
    const { bootDeadlineMs, baseDelayMs } = DEFAULT_RESTART_POLICY;

    await vi.advanceTimersByTimeAsync(bootDeadlineMs - 1);
    expect(forceKill).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
    expect(child?.kill).not.toHaveBeenCalled();
    expect(logger.entries).toContainEqual({
      level: "error",
      message: "host boot timed out",
      fields: { pid: 4242, generation: 1 },
    });

    child?.emit("exit", 9);
    await vi.advanceTimersByTimeAsync(baseDelayMs);
    expect(forked).toHaveLength(2);
    forked[1]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 2 });
    expect(onRestartReady).toHaveBeenCalledOnce();
  });

  it("gives up and tells the user after five hosts missed the boot deadline", async () => {
    const onLost = vi.fn();
    const forceKill = vi.spyOn(process, "kill");
    const supervisor = supervisorWith({ onLost });
    supervisor.start();

    for (let boot = 0; boot < 5; boot += 1) {
      await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);
      forked.at(-1)?.emit("exit", 9);
      await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.maxDelayMs);
    }

    expect(forked).toHaveLength(5);
    expect(forceKill).toHaveBeenCalledTimes(5);
    expect(onLost).toHaveBeenCalledOnce();
  });

  it("gives a migrating host the migration deadline instead of the boot deadline", async () => {
    const forceKill = vi.spyOn(process, "kill");
    const supervisor = supervisorWith({});
    supervisor.start();
    const { bootDeadlineMs, migrationDeadlineMs } = DEFAULT_RESTART_POLICY;

    forked[0]?.emit("message", { type: HOST_MIGRATING });
    await vi.advanceTimersByTimeAsync(bootDeadlineMs);
    expect(forceKill).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(migrationDeadlineMs - bootDeadlineMs);
    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
  });

  it("hands on the theme the host announces, which does not make it ready", async () => {
    const forceKill = vi.spyOn(process, "kill");
    const announced = { mode: "dark", lightTheme: "light", darkTheme: "nord" };
    const themes: unknown[] = [];
    const supervisor = supervisorWith({});
    supervisor.onTheme((theme) => themes.push(theme));
    supervisor.start();

    forked[0]?.emit("message", { type: HOST_THEME, theme: announced });
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);

    expect(themes).toEqual([announced]);
    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
  });

  it("hands on the shortcuts the user changed", () => {
    const heard: unknown[] = [];
    const supervisor = supervisorWith({});
    supervisor.onShortcutChanges((changes) => heard.push(changes));
    supervisor.start();
    const changes = { darwin: { "command-menu": [] } };

    forked[0]?.emit("message", { type: HOST_SHORTCUT_CHANGES, changes });
    forked[0]?.emit("message", {
      type: HOST_SHORTCUT_CHANGES,
      changes: "none",
    });

    expect(heard).toEqual([changes]);
  });

  it("hands on a secret request, which does not make the host ready, and posts the answer back", async () => {
    const forceKill = vi.spyOn(process, "kill");
    const requests: HostSecretRequest[] = [];
    const supervisor = supervisorWith({});
    supervisor.onSecretRequest((request) => requests.push(request));
    supervisor.start();
    const request = {
      type: HOST_SECRET_REQUEST,
      id: "request-1",
      action: "decrypt",
      text: "c2VhbGVk",
    } as const;

    forked[0]?.emit("message", request);
    forked[0]?.emit("message", { ...request, action: "sign" });
    supervisor.answerSecret({
      type: HOST_SECRET_ANSWER,
      id: "request-1",
      text: "plain",
    });
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);

    expect(requests).toEqual([request]);
    expect(forked[0]?.postMessage).toHaveBeenCalledWith(
      { type: HOST_SECRET_ANSWER, id: "request-1", text: "plain" },
      [],
    );
    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
  });

  it("hands on a cache of the pages to clear, and posts the answer back", () => {
    const asked: unknown[] = [];
    const supervisor = supervisorWith({});
    supervisor.onClearPageCache((message) => asked.push(message));
    supervisor.start();
    const message = {
      type: HOST_CLEAR_PAGE_CACHE,
      requestId: "request-1",
      cache: "code",
    } as const;

    forked[0]?.emit("message", message);
    forked[0]?.emit("message", { ...message, cache: "cookies" });
    const answer = {
      type: HOST_PAGE_CACHE_CLEARED,
      requestId: "request-1",
      isCleared: true,
    } as const;
    supervisor.pageCacheCleared(answer);

    expect(asked).toEqual([message]);
    expect(forked[0]?.postMessage).toHaveBeenCalledWith(answer, []);
  });

  it("hands on a folder pick the host asks for, which does not make it ready, and posts the answer back", async () => {
    const forceKill = vi.spyOn(process, "kill");
    const picks: string[] = [];
    const supervisor = supervisorWith({});
    supervisor.onPickFolder((requestId) => picks.push(requestId));
    supervisor.start();

    forked[0]?.emit("message", { type: HOST_PICK_FOLDER, requestId: "r1" });
    supervisor.folderPicked("r1", "/code/platform");
    supervisor.folderPicked("r2", null);
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);

    expect(picks).toEqual(["r1"]);
    expect(forked[0]?.postMessage).toHaveBeenCalledWith(
      { type: HOST_FOLDER_PICKED, requestId: "r1", path: "/code/platform" },
      [],
    );
    expect(forked[0]?.postMessage).toHaveBeenCalledWith(
      { type: HOST_FOLDER_PICKED, requestId: "r2", path: null },
      [],
    );
    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
  });

  it("hands on the notifications the host sends, which do not make it ready, and posts what the system answered back", async () => {
    const forceKill = vi.spyOn(process, "kill");
    const shown: unknown[] = [];
    const tests: string[] = [];
    let settingsOpened = 0;
    const cleared: unknown[] = [];
    const supervisor = supervisorWith({});
    supervisor.onClearNotifications((scope) => cleared.push(scope));
    supervisor.onNotify((notification) => shown.push(notification));
    supervisor.onTestNotification((requestId) => tests.push(requestId));
    supervisor.onOpenNotificationSettings(() => {
      settingsOpened += 1;
    });
    supervisor.start();
    const notification = {
      id: "n1",
      kind: "reply-finished",
      title: "Fix login",
      subtitle: "Finished · in Sign-in flow",
      body: "Done.",
      target: {
        kind: "session",
        taskId: "0190a6e0-0000-7000-8000-000000000001",
        sessionId: "0190a6e0-0000-7000-8000-000000000002",
      },
      sound: true,
    };

    forked[0]?.emit("message", { type: HOST_NOTIFY, notification });
    forked[0]?.emit("message", {
      type: HOST_TEST_NOTIFICATION,
      requestId: "t1",
    });
    forked[0]?.emit("message", { type: HOST_OPEN_NOTIFICATION_SETTINGS });
    forked[0]?.emit("message", {
      type: HOST_CLEAR_NOTIFICATIONS,
      scope: { kind: "run", runId: "0190a6e0-0000-7000-8000-000000000002" },
    });
    supervisor.notificationTested("t1", "allowed");
    supervisor.notificationPermission("blocked");
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);

    expect(shown).toEqual([notification]);
    expect(tests).toEqual(["t1"]);
    expect(settingsOpened).toBe(1);
    expect(cleared).toEqual([
      { kind: "run", runId: "0190a6e0-0000-7000-8000-000000000002" },
    ]);
    expect(forked[0]?.postMessage).toHaveBeenCalledWith(
      {
        type: HOST_NOTIFICATION_TESTED,
        requestId: "t1",
        permission: "allowed",
      },
      [],
    );
    expect(forked[0]?.postMessage).toHaveBeenCalledWith(
      { type: HOST_NOTIFICATION_PERMISSION, permission: "blocked" },
      [],
    );
    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
  });

  it("hands on the looks and the word on staying awake the host sends, which do not make it ready, and posts the presence back", async () => {
    const forceKill = vi.spyOn(process, "kill");
    const looks: string[] = [];
    const awake: boolean[] = [];
    const supervisor = supervisorWith({});
    supervisor.onLookPresence((requestId) => looks.push(requestId));
    supervisor.onKeepAwake((isAwake) => awake.push(isAwake));
    supervisor.start();

    forked[0]?.emit("message", { type: HOST_LOOK_PRESENCE, requestId: "p1" });
    forked[0]?.emit("message", { type: HOST_KEEP_AWAKE, isAwake: true });
    forked[0]?.emit("message", { type: HOST_KEEP_AWAKE, isAwake: false });
    supervisor.presenceSeen("p1", { isLocked: true, idleMs: 1000 });
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);

    expect(looks).toEqual(["p1"]);
    expect(awake).toEqual([true, false]);
    expect(forked[0]?.postMessage).toHaveBeenCalledWith(
      {
        type: HOST_PRESENCE_SEEN,
        requestId: "p1",
        presence: { isLocked: true, idleMs: 1000 },
      },
      [],
    );
    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
  });

  it("does not kill a host that got ready in time", async () => {
    const forceKill = vi.spyOn(process, "kill");
    const supervisor = supervisorWith({});
    supervisor.start();

    forked[0]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 4242 });
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);

    expect(forceKill).not.toHaveBeenCalled();
  });

  it("does not kill the pid of a host that already exited", async () => {
    const forceKill = vi.spyOn(process, "kill");
    const supervisor = supervisorWith({});
    supervisor.start();

    fail(forked[0], HOST_FATAL_REASON.databaseFromNewerVersion);
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);

    expect(forceKill).not.toHaveBeenCalled();
  });

  it("closes a port that arrives once the host was given up on", async () => {
    const supervisor = supervisorWith({});
    supervisor.start();
    await failInARow(5, HOST_FATAL_REASON.bootFailed);
    const { port, close } = fakePort();

    supervisor.connect(port);

    expect(close).toHaveBeenCalledOnce();
  });

  it("is lost once it gave up, and only then", async () => {
    const supervisor = supervisorWith({});
    supervisor.start();

    await failInARow(4, HOST_FATAL_REASON.bootFailed);
    expect(supervisor.isLost()).toBe(false);

    await failInARow(1, HOST_FATAL_REASON.bootFailed);
    expect(supervisor.isLost()).toBe(true);
  });

  it("is not lost when the data comes from a newer version, which a restart cannot fix", async () => {
    const supervisor = supervisorWith({});
    supervisor.start();

    fail(forked[0], HOST_FATAL_REASON.databaseFromNewerVersion);
    await vi.runAllTimersAsync();

    expect(supervisor.isLost()).toBe(false);
  });

  it("restarts a lost host with a fresh count, connects the ports that arrive, and tells who listens", async () => {
    const onRestartReady = vi.fn();
    const onLost = vi.fn();
    const supervisor = supervisorWith({ onRestartReady, onLost });
    supervisor.start();
    await failInARow(5, HOST_FATAL_REASON.bootFailed);
    onRestartReady.mockClear();
    onLost.mockClear();

    supervisor.restart();
    const { port, close } = fakePort();
    supervisor.connect(port);

    expect(supervisor.isLost()).toBe(false);
    expect(forked).toHaveLength(6);
    forked[5]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 6 });
    expect(onRestartReady).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
    expect(forked[5]?.postMessage).toHaveBeenCalledWith(
      { type: HOST_CONNECT },
      [port],
    );
    await failInARow(4, HOST_FATAL_REASON.bootFailed);
    expect(onLost).not.toHaveBeenCalled();
    await failInARow(1, HOST_FATAL_REASON.bootFailed);
    expect(onLost).toHaveBeenCalledOnce();
  });

  it("does not restart a host that is not lost", async () => {
    const supervisor = supervisorWith({});
    supervisor.start();
    fail(forked[0], HOST_FATAL_REASON.databaseFromNewerVersion);
    await vi.runAllTimersAsync();

    supervisor.restart();

    expect(forked).toHaveLength(1);
  });

  it("does not restart a lost host once it is stopping", async () => {
    const supervisor = supervisorWith({});
    supervisor.start();
    await failInARow(5, HOST_FATAL_REASON.bootFailed);
    await supervisor.stop();
    expect(supervisor.isLost()).toBe(false);

    supervisor.restart();

    expect(forked).toHaveLength(5);
    expect(supervisor.isLost()).toBe(false);
  });

  it("kills a host that does not stop in time, then gives up on it so quit completes", async () => {
    const logger = new RecordingLogger();
    const forceKill = vi.spyOn(process, "kill").mockReturnValue(true);
    const supervisor = supervisorWith({ logger });
    supervisor.start();
    const child = forked[0];
    const stopped = vi.fn();

    void supervisor.stop().then(stopped);
    await vi.advanceTimersByTimeAsync(HOST_STOP_TIMEOUT_MS);
    expect(child?.kill).toHaveBeenCalledOnce();
    expect(forceKill).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(HOST_KILL_TIMEOUT_MS);
    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
    expect(stopped).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(HOST_KILL_TIMEOUT_MS);
    expect(stopped).toHaveBeenCalledOnce();
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        message: "host did not exit, quitting without it",
      }),
    );
  });

  it("stops waiting as soon as the killed host exits", async () => {
    const forceKill = vi.spyOn(process, "kill").mockReturnValue(true);
    const supervisor = supervisorWith({});
    supervisor.start();
    const child = forked[0];
    child?.kill.mockImplementation(() => child.emit("exit", 0));

    const stopping = supervisor.stop();
    await vi.advanceTimersByTimeAsync(HOST_STOP_TIMEOUT_MS);
    await stopping;

    expect(child?.kill).toHaveBeenCalledOnce();
    expect(forceKill).not.toHaveBeenCalled();
  });

  it("closes a port that arrives while the host is stopping", async () => {
    const supervisor = supervisorWith({});
    supervisor.start();
    const child = forked[0];
    const stopping = supervisor.stop();
    const { port, close } = fakePort();

    supervisor.connect(port);
    child?.emit("exit", 0);
    await stopping;

    expect(close).toHaveBeenCalledOnce();
    expect(child?.postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: HOST_CONNECT }),
      [port],
    );
  });

  it("still stops when the pid it force-kills is already gone", async () => {
    const logger = new RecordingLogger();
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
    });
    const supervisor = supervisorWith({ logger });
    supervisor.start();

    const stopping = supervisor.stop();
    await vi.advanceTimersByTimeAsync(
      HOST_STOP_TIMEOUT_MS + 2 * HOST_KILL_TIMEOUT_MS,
    );

    await expect(stopping).resolves.toBeUndefined();
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        message: "host did not exit, quitting without it",
      }),
    );
  });

  it("stops without complaint when the host exits after SIGKILL", async () => {
    const logger = new RecordingLogger();
    const supervisor = supervisorWith({ logger });
    supervisor.start();
    const child = forked[0];
    vi.spyOn(process, "kill").mockImplementation(() => {
      child?.emit("exit", 9);
      return true;
    });
    const stopped = vi.fn();

    void supervisor.stop().then(stopped);
    await vi.advanceTimersByTimeAsync(
      HOST_STOP_TIMEOUT_MS + HOST_KILL_TIMEOUT_MS,
    );

    expect(stopped).toHaveBeenCalledOnce();
    expect(logger.entries).not.toContainEqual(
      expect.objectContaining({ level: "error" }),
    );
  });

  it("tells every listener, in the order they subscribed", () => {
    const heard: string[] = [];
    const supervisor = supervisorWith({ onReady: () => heard.push("first") });
    supervisor.onReady(() => heard.push("second"));

    supervisor.start();
    forked[0]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 4242 });

    expect(heard).toEqual(["first", "second"]);
  });

  it("runs a host that has no output pipes", () => {
    pipes.open = false;
    const onReady = vi.fn();
    const supervisor = supervisorWith({ onReady });

    supervisor.start();
    forked[0]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 4242 });

    expect(onReady).toHaveBeenCalledOnce();
  });

  it("does not count a late ready from a previous host towards the current one", async () => {
    const onLost = vi.fn();
    const supervisor = supervisorWith({ onLost });
    supervisor.start();

    await failInARow(4, HOST_FATAL_REASON.crashed);
    forked[3]?.emit("message", { type: HOST_READY, bootMs: 1, pid: 1 });
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.stableAfterMs);
    fail(forked[4], HOST_FATAL_REASON.crashed);
    await vi.runAllTimersAsync();

    expect(forked).toHaveLength(5);
    expect(onLost).toHaveBeenCalledOnce();
  });

  it("cancels a pending restart when it stops", async () => {
    const supervisor = supervisorWith({});
    supervisor.start();
    fail(forked[0], HOST_FATAL_REASON.crashed);

    await supervisor.stop();
    await vi.runAllTimersAsync();

    expect(forked).toHaveLength(1);
  });
});

type PtyProcessListeners = {
  onReady?: Parameters<PtyProcessSupervisor["onReady"]>[0];
  onExit?: Parameters<PtyProcessSupervisor["onExit"]>[0];
};

function ptySupervisorWith({
  onReady,
  onExit,
  ...overrides
}: Partial<PtyProcessSupervisorOptions> &
  PtyProcessListeners): PtyProcessSupervisor {
  const supervisor = new PtyProcessSupervisor({
    entry: "pty-process.mjs",
    logger: new RecordingLogger(),
    output,
    run: "run-1",
    policy: DEFAULT_RESTART_POLICY,
    stopTimeoutMs: HOST_STOP_TIMEOUT_MS,
    killTimeoutMs: HOST_KILL_TIMEOUT_MS,
    ...overrides,
  });
  if (onReady) supervisor.onReady(onReady);
  if (onExit) supervisor.onExit(onExit);
  return supervisor;
}

describe("PtyProcessSupervisor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(process, "kill").mockReturnValue(true);
    forked.splice(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("starts a Verdikt PTY process without ELECTRON_RUN_AS_NODE and says when it is ready", () => {
    vi.stubEnv("ELECTRON_RUN_AS_NODE", "1");
    const onReady = vi.fn();
    const supervisor = ptySupervisorWith({ onReady });

    supervisor.start();
    forked[0]?.emit("message", { type: PTY_PROCESS_READY, pid: 777 });

    expect(forked[0]?.serviceName).toBe("Verdikt PTY");
    expect(forked[0]?.env).not.toHaveProperty("ELECTRON_RUN_AS_NODE");
    expect(forked[0]?.env[HOST_ENV.runId]).toBe("run-1");
    expect(onReady).toHaveBeenCalledWith(
      expect.objectContaining({ pid: 777, generation: 1 }),
    );
  });

  it("restarts alone when it dies by itself, logs it as the pty process, and tells who listens", async () => {
    const logger = new RecordingLogger();
    const onExit = vi.fn();
    const supervisor = ptySupervisorWith({ logger, onExit });
    supervisor.start();

    forked[0]?.emit("spawn");
    forked[0]?.emit("exit", 9);
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.baseDelayMs);

    expect(onExit).toHaveBeenCalledOnce();
    expect(forked).toHaveLength(2);
    expect(
      logger.entries.map(({ level, message }) => ({ level, message })),
    ).toEqual([
      { level: "info", message: "pty process spawned" },
      { level: "warn", message: "pty process exited, restarting" },
    ]);
  });

  it("is stopped without a restart when suspended, and starts again after", async () => {
    const onExit = vi.fn();
    const supervisor = ptySupervisorWith({ onExit });
    supervisor.start();
    const first = forked[0];
    first?.postMessage.mockImplementation((message: { type: string }) => {
      if (message.type === PTY_PROCESS_SHUTDOWN) first.emit("exit", 0);
    });

    const suspended = supervisor.suspend();
    supervisor.start();
    await suspended;
    await vi.runAllTimersAsync();

    expect(onExit).toHaveBeenCalledOnce();
    expect(forked).toHaveLength(2);
  });

  it("stops for good once a suspension under way is over", async () => {
    const supervisor = ptySupervisorWith({});
    supervisor.start();
    const child = forked[0];
    child?.postMessage.mockImplementation((message: { type: string }) => {
      if (message.type === PTY_PROCESS_SHUTDOWN) child.emit("exit", 0);
    });

    void supervisor.suspend();
    await supervisor.stop();
    supervisor.start();
    await vi.runAllTimersAsync();

    expect(forked).toHaveLength(1);
  });

  it("kills a pty process that misses the boot deadline, then restarts it", async () => {
    const logger = new RecordingLogger();
    const forceKill = vi.spyOn(process, "kill");
    const supervisor = ptySupervisorWith({ logger });
    supervisor.start();

    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.bootDeadlineMs);
    forked[0]?.emit("exit", 9);
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.baseDelayMs);

    expect(forceKill).toHaveBeenCalledExactlyOnceWith(4242, "SIGKILL");
    expect(logger.entries).toContainEqual({
      level: "error",
      message: "pty process boot timed out",
      fields: { pid: 4242, generation: 1 },
    });
    expect(forked).toHaveLength(2);
  });

  it("says it gave up after five failed starts, and starts afresh when asked again", async () => {
    const logger = new RecordingLogger();
    const supervisor = ptySupervisorWith({ logger });
    supervisor.start();

    for (let failure = 0; failure < 5; failure += 1) {
      forked.at(-1)?.emit("exit", 1);
      await vi.runAllTimersAsync();
    }
    expect(forked).toHaveLength(5);
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: "fatal",
        message:
          "pty process keeps failing: no terminal opens until the host restarts",
      }),
    );

    supervisor.start();
    forked.at(-1)?.emit("exit", 1);
    await vi.runAllTimersAsync();

    expect(forked).toHaveLength(7);
  });

  it("waits for a stop under way when suspended", async () => {
    const supervisor = ptySupervisorWith({});
    supervisor.start();
    const child = forked[0];
    const stopping = supervisor.stop();

    const suspended = vi.fn();
    void supervisor.suspend().then(suspended);
    await vi.advanceTimersByTimeAsync(0);
    expect(suspended).not.toHaveBeenCalled();

    child?.emit("exit", 0);
    await stopping;
    await vi.advanceTimersByTimeAsync(0);
    expect(suspended).toHaveBeenCalledOnce();
  });

  it("starts no second process while a restart is pending", async () => {
    const supervisor = ptySupervisorWith({});
    supervisor.start();

    forked[0]?.emit("exit", 1);
    supervisor.start();
    await vi.advanceTimersByTimeAsync(DEFAULT_RESTART_POLICY.baseDelayMs);

    expect(forked).toHaveLength(2);
  });

  it("stops for good, and hands a channel only to a running process", async () => {
    const supervisor = ptySupervisorWith({});
    supervisor.start();
    const child = forked[0];
    child?.postMessage.mockImplementation((message: { type: string }) => {
      if (message.type === PTY_PROCESS_SHUTDOWN) child.emit("exit", 0);
    });
    const live = fakePort();
    supervisor.link(live.port);

    await supervisor.stop();
    const late = fakePort();
    supervisor.link(late.port);
    supervisor.start();
    await vi.runAllTimersAsync();

    expect(child?.postMessage).toHaveBeenCalledWith(
      { type: PTY_PROCESS_CHANNEL },
      [live.port],
    );
    expect(late.close).toHaveBeenCalledOnce();
    expect(forked).toHaveLength(1);
  });
});

describe("HostSupervisor and the pty process", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(process, "kill").mockReturnValue(true);
    forked.splice(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("hands the host its end of the pty channel, and closes it when no host runs", async () => {
    const onExit = vi.fn();
    const supervisor = supervisorWith({ onExit });
    supervisor.start();
    const live = fakePort();
    supervisor.linkPtyProcess(live.port);

    fail(forked[0], HOST_FATAL_REASON.databaseFromNewerVersion);
    const late = fakePort();
    supervisor.linkPtyProcess(late.port);
    await vi.runAllTimersAsync();

    expect(forked[0]?.postMessage).toHaveBeenCalledWith(
      { type: HOST_PTY_CHANNEL },
      [live.port],
    );
    expect(late.close).toHaveBeenCalledOnce();
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("tells a running host the page is gone, and nobody when no host runs", async () => {
    const supervisor = supervisorWith({});
    supervisor.pageGone();
    supervisor.start();

    supervisor.pageGone();
    fail(forked[0], HOST_FATAL_REASON.databaseFromNewerVersion);
    await vi.runAllTimersAsync();
    supervisor.pageGone();

    expect(forked).toHaveLength(1);
    expect(forked[0]?.postMessage).toHaveBeenCalledTimes(1);
    expect(forked[0]?.postMessage).toHaveBeenCalledWith(
      { type: HOST_PAGE_GONE },
      [],
    );
  });

  it("asks a running host to wake its sync engine, and nobody when no host runs", () => {
    const supervisor = supervisorWith({});
    supervisor.wake();
    supervisor.start();

    supervisor.wake();

    expect(forked).toHaveLength(1);
    expect(forked[0]?.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: HOST_WAKE },
      [],
    );
  });
});

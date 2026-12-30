import { ORPCError } from "@orpc/client";
import { implement, os as procedures } from "@orpc/server";
import { RPCHandler } from "@orpc/server/message-port";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import {
  APP_LINK_MESSAGE,
  APP_LINK_REQUEST,
  APP_MOVE_REQUEST,
  DESKTOP_GLOBAL,
  FULL_SCREEN_MESSAGE,
  HOST_LOST_MESSAGE,
  HOST_PORT_MESSAGE,
  HOST_PORT_REQUEST,
  HOST_RESTART_REQUEST,
  NOTIFICATION_MESSAGE,
  PROBLEM_REPORT_MESSAGE,
  PROBLEM_REPORT_REQUEST,
  QUIT_ANSWER_MESSAGE,
  QUIT_REQUEST_MESSAGE,
  SHORTCUT_MESSAGE,
  SHORTCUT_PRESS_MESSAGE,
  SHORTCUT_RECORDING_MESSAGE,
  TYPING_READY_MESSAGE,
  UPDATE_BLOCKED_MESSAGE,
  UPDATE_CHECK_MESSAGE,
  UPDATE_INSTALL_REQUEST,
  UPDATE_READY_MESSAGE,
  UPDATE_REQUEST,
} from "./electron-bridge.js";
import type { AccessAppLink, DesktopBridge } from "./electron-bridge.js";
import {
  connectElectronHost,
  exceptionCodeOf,
  failedRequestOf,
  getDesktopBridge,
  HostConnectionLostError,
  HostUnavailableError,
  isDesktopShell,
  isHostConnectionLost,
  isHostUnavailable,
} from "./electron-client.js";
import type {
  ElectronHostConnection,
  HostConnectionStatus,
} from "./electron-client.js";
import { REQUEST_ID_HEADER } from "./exception-codes.js";
import { syncContract, systemContract, terminalContract } from "./index.js";
import type { HostInfo, OpenAccessLinkInput } from "./index.js";

type MessageListener = (event: MessageEvent) => void;

type DeliverOptions = { source?: Window; type?: string };

type FakeWindow = {
  window: Window;
  posted: unknown[];
  listeners: Set<MessageListener>;
  deliver(port: MessagePort, options?: DeliverOptions): void;
  loseHost(options?: { source?: Window }): void;
};

type ServedHost = { port: MessagePort; closed: Promise<void>; die(): void };

const openPorts: MessagePort[] = [];
const connections: ElectronHostConnection[] = [];

const bridge: DesktopBridge = {
  platform: "darwin",
  versions: { electron: "1", chrome: "2", node: "3" },
  pathOfFile: () => null,
};

function isWindow(value: unknown): value is Window {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "postMessage") === "function" &&
    typeof Reflect.get(value, "addEventListener") === "function" &&
    typeof Reflect.get(value, "removeEventListener") === "function"
  );
}

function isMessageEvent(value: unknown): value is MessageEvent {
  return (
    typeof value === "object" &&
    value !== null &&
    "source" in value &&
    "data" in value &&
    "ports" in value
  );
}

function toWindow(value: unknown): Window {
  if (!isWindow(value)) {
    throw new TypeError("fake window is missing a Window method");
  }
  return value;
}

function toMessageEvent(value: unknown): MessageEvent {
  if (!isMessageEvent(value)) {
    throw new TypeError("fake event is missing a MessageEvent field");
  }
  return value;
}

function createFakeWindow(): FakeWindow {
  const posted: unknown[] = [];
  const listeners = new Set<MessageListener>();
  const target = toWindow({
    postMessage(message: unknown) {
      posted.push(message);
    },
    addEventListener(type: string, listener: MessageListener) {
      if (type === "message") {
        listeners.add(listener);
      }
    },
    removeEventListener(type: string, listener: MessageListener) {
      if (type === "message") {
        listeners.delete(listener);
      }
    },
  });
  return {
    window: target,
    posted,
    listeners,
    deliver(port, options = {}) {
      const event = toMessageEvent({
        source: options.source ?? target,
        data: { type: options.type ?? HOST_PORT_MESSAGE },
        ports: [port],
      });
      for (const listener of listeners) {
        listener(event);
      }
    },
    loseHost(options = {}) {
      const event = toMessageEvent({
        source: options.source ?? target,
        data: { type: HOST_LOST_MESSAGE },
        ports: [],
      });
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

function windowWith(value: unknown): Window {
  const target = createFakeWindow().window;
  Reflect.set(target, DESKTOP_GLOBAL, value);
  return target;
}

function hostInfo(version: string): HostInfo {
  return {
    version,
    channel: "dev",
    platform: "test",
    pid: 1,
    startedAt: new Date(0).toISOString(),
    bootMs: 1,
  };
}

function servePort(upgrade: (port: MessagePort) => void): ServedHost {
  const channel = new MessageChannel();
  const closed = new Promise<void>((resolve) => {
    channel.port2.addEventListener("close", () => {
      resolve();
    });
  });
  upgrade(channel.port2);
  channel.port2.start();
  openPorts.push(channel.port1, channel.port2);
  return {
    port: channel.port1,
    closed,
    die: () => channel.port2.close(),
  };
}

function serveHost(version: string): ServedHost {
  const os = implement({ system: systemContract, terminal: terminalContract });
  const router = os.router({
    system: {
      info: os.system.info.handler(() => hostInfo(version)),
      watchCommandWrites: os.system.watchCommandWrites.handler(
        async function* () {},
      ),
    },
    terminal: {
      open: os.terminal.open.handler(() => null),
      resize: os.terminal.resize.handler(() => null),
      attach: os.terminal.attach.handler(() => null),
      close: os.terminal.close.handler(() => null),
      foregroundCommands: os.terminal.foregroundCommands.handler(() => ({
        commands: [],
      })),
    },
  });
  return servePort((port) => {
    new RPCHandler(router).upgrade(port, { context: {} });
  });
}

function connect(fake: FakeWindow): ElectronHostConnection {
  const connection = connectElectronHost(fake.window);
  connections.push(connection);
  return connection;
}

function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const connection of connections.splice(0)) {
    connection.dispose();
  }
  for (const port of openPorts.splice(0)) {
    port.close();
  }
});

describe("connectElectronHost", () => {
  it("posts a host port request on connect", () => {
    const fake = createFakeWindow();

    connect(fake);

    expect(fake.posted).toEqual([{ type: HOST_PORT_REQUEST }]);
    expect(fake.listeners.size).toBe(1);
  });

  it("answers a call once the host port arrives", async () => {
    const fake = createFakeWindow();
    const { client } = connect(fake);

    fake.deliver(serveHost("1.0.0").port);

    await expect(client.system.info()).resolves.toMatchObject({
      version: "1.0.0",
    });
  });

  it("holds a call made before the port arrives until it does", async () => {
    const fake = createFakeWindow();
    const { client } = connect(fake);
    const onSettled = vi.fn();

    const pending = client.system.info().finally(onSettled);
    await settle();
    expect(onSettled).not.toHaveBeenCalled();

    fake.deliver(serveHost("1.0.0").port);

    await expect(pending).resolves.toMatchObject({ version: "1.0.0" });
  });

  it("ignores messages from another source or with another type", async () => {
    const fake = createFakeWindow();
    const { client } = connect(fake);
    const onSettled = vi.fn();

    const pending = client.system.info().finally(onSettled);
    fake.deliver(serveHost("other-source").port, {
      source: createFakeWindow().window,
    });
    fake.deliver(serveHost("other-type").port, { type: "something-else" });
    await settle();
    expect(onSettled).not.toHaveBeenCalled();

    fake.deliver(serveHost("1.0.0").port);

    await expect(pending).resolves.toMatchObject({ version: "1.0.0" });
  });

  it("swaps to a new port, closes the previous one and notifies listeners", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const { client } = connection;
    const listener = vi.fn();
    connection.onReconnect(listener);
    const first = serveHost("1.0.0");

    fake.deliver(first.port);
    await expect(client.system.info()).resolves.toMatchObject({
      version: "1.0.0",
    });
    expect(listener).not.toHaveBeenCalled();

    fake.deliver(serveHost("2.0.0").port);

    expect(listener).toHaveBeenCalledOnce();
    await expect(first.closed).resolves.toBeUndefined();
    await expect(client.system.info()).resolves.toMatchObject({
      version: "2.0.0",
    });
  });

  it("holds a call made after the host died until the new port answers it", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const { client } = connection;
    const listener = vi.fn();
    connection.onReconnect(listener);
    const first = serveHost("1.0.0");
    fake.deliver(first.port);
    await expect(client.system.info()).resolves.toMatchObject({
      version: "1.0.0",
    });

    first.die();
    await settle();
    const pending = client.system.info();
    const onSettled = vi.fn();
    void pending.finally(onSettled);
    await settle();
    expect(onSettled).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();

    fake.deliver(serveHost("2.0.0").port);

    await expect(pending).resolves.toMatchObject({ version: "2.0.0" });
    expect(listener).toHaveBeenCalledOnce();
  });

  it("holds a call for as long as the host is away, with no deadline", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fake = createFakeWindow();
    const { client } = connect(fake);
    const onSettled = vi.fn();

    const pending = client.system.info().finally(onSettled);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(onSettled).not.toHaveBeenCalled();
    vi.useRealTimers();

    fake.deliver(serveHost("1.0.0").port);

    await expect(pending).resolves.toMatchObject({ version: "1.0.0" });
  });

  it("does not call a listener that unsubscribed", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const kept = vi.fn();
    const removed = vi.fn();
    connection.onReconnect(kept);
    const unsubscribe = connection.onReconnect(removed);

    unsubscribe();
    fake.deliver(serveHost("1.0.0").port);
    fake.deliver(serveHost("2.0.0").port);

    expect(kept).toHaveBeenCalledOnce();
    expect(removed).not.toHaveBeenCalled();
  });

  it("removes its listener and closes the port on dispose", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const host = serveHost("1.0.0");
    fake.deliver(host.port);

    connection.dispose();

    expect(fake.listeners.size).toBe(0);
    await expect(host.closed).resolves.toBeUndefined();
  });
});

function bareHost(): {
  port: MessagePort;
  received: MessageEvent[];
  die(): void;
} {
  const channel = new MessageChannel();
  const received: MessageEvent[] = [];
  channel.port2.addEventListener("message", (event) => {
    received.push(event);
  });
  channel.port2.start();
  openPorts.push(channel.port1, channel.port2);
  return {
    port: channel.port1,
    received,
    die: () => channel.port2.close(),
  };
}

function closingLikeABrowser(port: MessagePort): MessagePort {
  let closedHere = false;
  port.addEventListener("close", (event) => {
    if (closedHere) {
      event.stopImmediatePropagation();
    }
  });
  const closeNode = port.close.bind(port);
  port.close = () => {
    closedHere = true;
    closeNode();
  };
  return port;
}

describe("ElectronHostConnection.transfer", () => {
  it("posts the frame and the port on the current host port", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const host = bareHost();
    fake.deliver(host.port);
    const { port1 } = new MessageChannel();
    openPorts.push(port1);

    await connection.transfer({ type: "frame" }, port1);

    await vi.waitFor(() => {
      expect(host.received).toHaveLength(1);
    });
    expect(host.received[0]?.data).toEqual({ type: "frame" });
    expect(host.received[0]?.ports).toHaveLength(1);
  });

  it("waits for a host port before it transfers", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const { port1 } = new MessageChannel();
    openPorts.push(port1);

    const transferring = connection.transfer({ type: "frame" }, port1);
    await settle();
    const host = bareHost();
    fake.deliver(host.port);
    await transferring;

    await vi.waitFor(() => {
      expect(host.received).toHaveLength(1);
    });
  });

  it("fails with HostUnavailableError once the host is lost", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const { port1 } = new MessageChannel();
    openPorts.push(port1);

    const transferring = connection.transfer({ type: "frame" }, port1);
    fake.loseHost();

    await expect(transferring).rejects.toBeInstanceOf(HostUnavailableError);
  });
});

describe("getDesktopBridge", () => {
  it("returns a valid bridge", () => {
    const target = windowWith(bridge);

    expect(getDesktopBridge(target)).toBe(bridge);
    expect(isDesktopShell(target)).toBe(true);
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["a string", "darwin"],
    ["without platform", { versions: bridge.versions }],
    ["with a non-string platform", { platform: 1, versions: bridge.versions }],
    ["without versions", { platform: "darwin" }],
    ["with null versions", { platform: "darwin", versions: null }],
    ["without pathOfFile", { platform: "darwin", versions: bridge.versions }],
    [
      "with a pathOfFile that is not a function",
      { platform: "darwin", versions: bridge.versions, pathOfFile: "/" },
    ],
  ])("rejects a bridge %s", (_label, value) => {
    const target = windowWith(value);

    expect(getDesktopBridge(target)).toBeNull();
    expect(isDesktopShell(target)).toBe(false);
  });
});

describe("connectElectronHost beyond what a Node MessagePort shows", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts the port it adopts, which a browser requires", () => {
    const fake = createFakeWindow();
    connect(fake);
    const { port } = serveHost("1.0.0");
    const start = vi.spyOn(port, "start");

    fake.deliver(port);

    expect(start).toHaveBeenCalled();
  });

  it("fails a call made after dispose instead of using the closed port", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    fake.deliver(serveHost("1.0.0").port);
    await connection.client.system.info();

    connection.dispose();

    await expect(connection.client.system.info()).rejects.toSatisfy(
      isHostUnavailable,
    );
  });

  it("fails a call held at dispose", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const pending = connection.client.system.info();

    connection.dispose();

    await expect(pending).rejects.toSatisfy(isHostUnavailable);
  });
});

function track(connection: ElectronHostConnection): HostConnectionStatus[] {
  const seen: HostConnectionStatus[] = [];
  connection.onStatusChange(() => {
    seen.push(connection.status());
  });
  return seen;
}

describe("ElectronHostConnection status", () => {
  it("is connecting until the first port arrives, then connected", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const seen = track(connection);

    expect(connection.status()).toBe("connecting");

    fake.deliver(serveHost("1.0.0").port);

    expect(connection.status()).toBe("connected");
    expect(seen).toEqual(["connected"]);
  });

  it("is reconnecting once the port closes, and connected again on the next port", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const first = serveHost("1.0.0");
    fake.deliver(first.port);
    const seen = track(connection);

    first.die();
    await vi.waitFor(() => {
      expect(connection.status()).toBe("reconnecting");
    });
    fake.deliver(serveHost("2.0.0").port);

    expect(connection.status()).toBe("connected");
    expect(seen).toEqual(["reconnecting", "connected"]);
  });

  it("logs each host port it adopts, which the desktop app keeps in verbose mode", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const fake = createFakeWindow();
    connect(fake);

    fake.deliver(serveHost("1.0.0").port);
    fake.deliver(serveHost("2.0.0").port);

    expect(info.mock.calls).toEqual([
      ["adopted the first host port"],
      ["adopted a new host port"],
    ]);
  });

  it("does not report a change when a new port replaces a live one", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    fake.deliver(serveHost("1.0.0").port);
    const seen = track(connection);

    fake.deliver(serveHost("2.0.0").port);

    expect(seen).toEqual([]);
  });

  it("is lost when the desktop app gives up, and fails held and new calls without waiting", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const first = serveHost("1.0.0");
    fake.deliver(first.port);
    first.die();
    await settle();
    const held = connection.client.system.info();

    fake.loseHost();

    expect(connection.status()).toBe("lost");
    await expect(held).rejects.toBeInstanceOf(HostUnavailableError);
    await expect(connection.client.system.info()).rejects.toSatisfy(
      isHostUnavailable,
    );
  });

  it("ignores a lost notice from another source", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);

    fake.loseHost({ source: createFakeWindow().window });

    expect(connection.status()).toBe("connecting");
  });

  it("asks the desktop app to restart a lost host, and holds calls again until its port arrives", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    fake.loseHost();
    const seen = track(connection);

    connection.restart();

    expect(fake.posted).toContainEqual({ type: HOST_RESTART_REQUEST });
    expect(connection.status()).toBe("restarting");
    const pending = connection.client.system.info();
    fake.deliver(serveHost("2.0.0").port);
    await expect(pending).resolves.toMatchObject({ version: "2.0.0" });
    expect(seen).toEqual(["restarting", "connected"]);
  });

  it("is lost again when a restarted host is given up on too", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    fake.loseHost();
    connection.restart();
    const pending = connection.client.system.info();

    fake.loseHost();

    expect(connection.status()).toBe("lost");
    await expect(pending).rejects.toSatisfy(isHostUnavailable);
  });

  it("does not ask for a restart while the host is not lost", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    fake.deliver(serveHost("1.0.0").port);

    connection.restart();

    expect(fake.posted).not.toContainEqual({ type: HOST_RESTART_REQUEST });
    expect(connection.status()).toBe("connected");
  });

  it("does not call a status listener that unsubscribed", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onStatusChange(listener);

    unsubscribe();
    fake.deliver(serveHost("1.0.0").port);

    expect(listener).not.toHaveBeenCalled();
  });
});

function postShortcut(
  fake: FakeWindow,
  shortcut: unknown,
  source: Window = fake.window,
): void {
  const event = toMessageEvent({
    source,
    data: { type: SHORTCUT_MESSAGE, shortcut },
    ports: [],
  });
  for (const listener of fake.listeners) {
    listener(event);
  }
}

describe("ElectronHostConnection shortcuts", () => {
  it("passes a fired shortcut to its listeners until they unsubscribe", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onShortcut(listener);

    postShortcut(fake, { id: "toggle-sidebar", index: 0 });
    unsubscribe();
    postShortcut(fake, { id: "toggle-sidebar", index: 0 });

    expect(listener).toHaveBeenCalledExactlyOnceWith({
      id: "toggle-sidebar",
      index: 0,
    });
  });

  it("refuses an unknown shortcut, a malformed one and one from another source", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    connection.onShortcut(listener);

    postShortcut(fake, { id: "launch-rockets", index: 0 });
    postShortcut(fake, { id: "toggle-sidebar", index: -1 });
    postShortcut(fake, { id: "toggle-sidebar", index: 0.5 });
    postShortcut(fake, { id: "toggle-sidebar" });
    postShortcut(fake, "toggle-sidebar");
    postShortcut(fake, null);
    postShortcut(
      fake,
      { id: "toggle-sidebar", index: 0 },
      createFakeWindow().window,
    );

    expect(listener).not.toHaveBeenCalled();
  });
});

function postPress(
  fake: FakeWindow,
  press: unknown,
  source: Window = fake.window,
): void {
  const event = toMessageEvent({
    source,
    data: { type: SHORTCUT_PRESS_MESSAGE, press },
    ports: [],
  });
  for (const listener of fake.listeners) {
    listener(event);
  }
}

describe("ElectronHostConnection shortcut recording", () => {
  const PRESS = {
    key: "k",
    code: "KeyK",
    meta: true,
    alt: false,
    shift: false,
    ctrl: false,
  };

  it("asks the shell to record, then to stop", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);

    connection.recordShortcut(true);
    connection.recordShortcut(false);

    expect(fake.posted.slice(-2)).toEqual([
      { type: SHORTCUT_RECORDING_MESSAGE, recording: true },
      { type: SHORTCUT_RECORDING_MESSAGE, recording: false },
    ]);
  });

  it("passes each press, and the end of the recording, until the listener unsubscribes", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onShortcutPress(listener);

    postPress(fake, PRESS);
    postPress(fake, null);
    unsubscribe();
    postPress(fake, PRESS);

    expect(listener.mock.calls).toEqual([[PRESS], [null]]);
  });

  it("refuses a malformed press and one from another source", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    connection.onShortcutPress(listener);

    postPress(fake, { ...PRESS, meta: "yes" });
    postPress(fake, "k");
    postPress(fake, undefined);
    postPress(fake, PRESS, createFakeWindow().window);

    expect(listener).not.toHaveBeenCalled();
  });
});

function postNotification(
  fake: FakeWindow,
  notification: unknown,
  source: Window = fake.window,
): void {
  const event = toMessageEvent({
    source,
    data: { type: NOTIFICATION_MESSAGE, notification },
    ports: [],
  });
  for (const listener of fake.listeners) {
    listener(event);
  }
}

const NOTIFICATION = {
  id: "reply-finished:0190a6e0-0000-7000-8000-000000000002:1",
  kind: "reply-finished",
  title: "Fix login finished",
  subtitle: "Sign-in flow",
  body: "I changed the redirect after sign-in.",
  target: {
    kind: "session",
    taskId: "0190a6e0-0000-7000-8000-000000000001",
    sessionId: "0190a6e0-0000-7000-8000-000000000002",
  },
  sound: true,
} as const;

describe("ElectronHostConnection notifications", () => {
  it("passes a notification the window was handed to its listeners until they unsubscribe", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onNotification(listener);

    postNotification(fake, NOTIFICATION);
    unsubscribe();
    postNotification(fake, NOTIFICATION);

    expect(listener).toHaveBeenCalledExactlyOnceWith(NOTIFICATION);
  });

  it("keeps what came before the page listened, and tells it once", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    postNotification(fake, NOTIFICATION);
    const first = vi.fn();
    const second = vi.fn();

    connection.onNotification(first);
    connection.onNotification(second);

    expect(first).toHaveBeenCalledExactlyOnceWith(NOTIFICATION);
    expect(second).not.toHaveBeenCalled();
  });

  it("refuses a malformed notification and one from another source", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    connection.onNotification(listener);

    postNotification(fake, { ...NOTIFICATION, kind: "launch-rockets" });
    postNotification(fake, { ...NOTIFICATION, target: { kind: "session" } });
    postNotification(fake, { ...NOTIFICATION, extra: true });
    postNotification(fake, null);
    postNotification(fake, NOTIFICATION, createFakeWindow().window);

    expect(listener).not.toHaveBeenCalled();
  });
});

function postQuitRequest(
  fake: FakeWindow,
  source: Window,
  subject: unknown = "app",
): void {
  const event = toMessageEvent({
    source,
    data: { type: QUIT_REQUEST_MESSAGE, subject },
    ports: [],
  });
  for (const listener of fake.listeners) {
    listener(event);
  }
}

function postFullScreen(
  fake: FakeWindow,
  source: Window,
  fullScreen: unknown,
): void {
  const event = toMessageEvent({
    source,
    data: { type: FULL_SCREEN_MESSAGE, fullScreen },
    ports: [],
  });
  for (const listener of fake.listeners) {
    listener(event);
  }
}

describe("ElectronHostConnection full screen", () => {
  it("says whether the window is in full screen, from the window alone, and tells its listeners until they unsubscribe", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onFullScreenChange(listener);

    expect(connection.fullScreen()).toBe(false);
    postFullScreen(fake, createFakeWindow().window, true);
    expect(connection.fullScreen()).toBe(false);
    postFullScreen(fake, fake.window, true);
    expect(connection.fullScreen()).toBe(true);
    unsubscribe();
    postFullScreen(fake, fake.window, "yes");

    expect(connection.fullScreen()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

function postUpdateReady(
  fake: FakeWindow,
  source: Window,
  version: unknown,
): void {
  const event = toMessageEvent({
    source,
    data: { type: UPDATE_READY_MESSAGE, version },
    ports: [],
  });
  for (const listener of fake.listeners) {
    listener(event);
  }
}

describe("ElectronHostConnection updates", () => {
  it("asks the desktop app to download a release, and to restart to install it", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);

    connection.requestUpdate("0.8.0");
    connection.installUpdate();

    expect(fake.posted).toEqual([
      { type: HOST_PORT_REQUEST },
      { type: UPDATE_REQUEST, version: "0.8.0" },
      { type: UPDATE_INSTALL_REQUEST },
    ]);
  });

  it("says which release is downloaded, from the window alone, and tells its listeners until they unsubscribe", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onUpdateReady(listener);

    expect(connection.updateReady()).toBeNull();
    postUpdateReady(fake, createFakeWindow().window, "0.8.0");
    postUpdateReady(fake, fake.window, 8);
    expect(connection.updateReady()).toBeNull();
    postUpdateReady(fake, fake.window, "0.8.0");
    expect(connection.updateReady()).toBe("0.8.0");
    unsubscribe();
    postUpdateReady(fake, fake.window, "0.8.1");

    expect(connection.updateReady()).toBe("0.8.1");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

function postUpdateBlocked(
  fake: FakeWindow,
  source: Window,
  block: unknown,
): void {
  const event = toMessageEvent({
    source,
    data: { type: UPDATE_BLOCKED_MESSAGE, block },
    ports: [],
  });
  for (const listener of fake.listeners) {
    listener(event);
  }
}

describe("ElectronHostConnection blocked updates", () => {
  it("says why updates in place are blocked, from the window alone, and tells its listeners until they unsubscribe", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onUpdateBlocked(listener);

    expect(connection.updateBlocked()).toBeNull();
    postUpdateBlocked(fake, createFakeWindow().window, "outside-applications");
    postUpdateBlocked(fake, fake.window, "elsewhere");
    expect(connection.updateBlocked()).toBeNull();
    postUpdateBlocked(fake, fake.window, "outside-applications");
    expect(connection.updateBlocked()).toBe("outside-applications");
    unsubscribe();
    postUpdateBlocked(fake, fake.window, "outside-applications");

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("asks the desktop app to move itself to the Applications folder", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);

    connection.moveToApplications();

    expect(fake.posted).toEqual([
      { type: HOST_PORT_REQUEST },
      { type: APP_MOVE_REQUEST },
    ]);
  });
});

describe("ElectronHostConnection update checks", () => {
  it("passes a request to check for updates to its listeners until they unsubscribe, from the window alone", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onUpdateCheck(listener);
    const post = (source: Window): void => {
      const event = toMessageEvent({
        source,
        data: { type: UPDATE_CHECK_MESSAGE },
        ports: [],
      });
      for (const each of fake.listeners) {
        each(event);
      }
    };

    post(createFakeWindow().window);
    post(fake.window);
    unsubscribe();
    post(fake.window);

    expect(listener).toHaveBeenCalledTimes(1);
  });
});

function typingReady(hold: number | null): object {
  return { type: TYPING_READY_MESSAGE, hold };
}

describe("ElectronHostConnection quit requests", () => {
  it("passes a request to quit to its listeners until they unsubscribe, from the window alone", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onQuitRequest(listener);

    postQuitRequest(fake, createFakeWindow().window);
    postQuitRequest(fake, fake.window);
    unsubscribe();
    postQuitRequest(fake, fake.window);

    expect(listener.mock.calls).toEqual([["app"]]);
  });

  it("says whether the app or the window is about to go, and takes anything else for the app", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    connection.onQuitRequest(listener);

    postQuitRequest(fake, fake.window, "window");
    postQuitRequest(fake, fake.window, "app");
    postQuitRequest(fake, fake.window, "tab");

    expect(listener.mock.calls).toEqual([["window"], ["app"], ["app"]]);
  });

  it("answers the desktop app", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);

    connection.answerQuit("asking");
    connection.answerQuit("keep");

    expect(fake.posted).toEqual([
      { type: HOST_PORT_REQUEST },
      { type: QUIT_ANSWER_MESSAGE, answer: "asking" },
      { type: QUIT_ANSWER_MESSAGE, answer: "keep" },
    ]);
  });

  it("names the last hold a shortcut started once the page is ready for the keys", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const readyAfter = (shortcut?: object) => {
      if (shortcut) {
        postShortcut(fake, { index: 0, ...shortcut });
      }
      connection.typingReady();
      return fake.posted.at(-1);
    };

    expect(readyAfter()).toEqual(typingReady(null));
    expect(readyAfter({ id: "command-menu", hold: "7" })).toEqual(
      typingReady(null),
    );
    expect(readyAfter({ id: "command-menu", hold: 7 })).toEqual(typingReady(7));
    expect(readyAfter({ id: "toggle-sidebar" })).toEqual(typingReady(7));
    expect(readyAfter({ id: "label-task", hold: 8 })).toEqual(typingReady(8));
  });

  it("knows the hold by the time its listeners hear the shortcut", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    connection.onShortcut(() => {
      connection.typingReady();
    });

    postShortcut(fake, { id: "command-menu", index: 0, hold: 7 });

    expect(fake.posted).toContainEqual({ type: TYPING_READY_MESSAGE, hold: 7 });
  });
});

function postAppLink(
  fake: FakeWindow,
  link: unknown,
  source: Window = fake.window,
): void {
  const event = toMessageEvent({
    source,
    data: { type: APP_LINK_MESSAGE, link },
    ports: [],
  });
  for (const listener of fake.listeners) {
    listener(event);
  }
}

const JOIN = {
  kind: "join",
  server: "https://verdikt.northwind.dev",
  token: "k7Qm2x9RtVbA4nLp",
} as const;

describe("ElectronHostConnection app links", () => {
  it("hands the page the link the host opens", () => {
    expectTypeOf<AccessAppLink>().toEqualTypeOf<OpenAccessLinkInput>();
  });

  it("asks the desktop app for its link when the first listener subscribes, and only then", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    expect(fake.posted).toEqual([{ type: HOST_PORT_REQUEST }]);

    connection.onAppLink(vi.fn());
    connection.onAppLink(vi.fn());

    expect(fake.posted).toEqual([
      { type: HOST_PORT_REQUEST },
      { type: APP_LINK_REQUEST },
    ]);
  });

  it("passes a received link to its listeners until they unsubscribe", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    const unsubscribe = connection.onAppLink(listener);
    const doc = { kind: "doc", server: "s", taskId: "t", path: "p" } as const;

    postAppLink(fake, { ...JOIN, extra: true });
    postAppLink(fake, doc);
    unsubscribe();
    connection.onAppLink(vi.fn());
    postAppLink(fake, JOIN);

    expect(listener.mock.calls).toEqual([[JOIN], [doc]]);
  });

  it("keeps a link that arrives while nobody listens for the next listener", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    connection.onAppLink(vi.fn())();

    postAppLink(fake, JOIN);
    const listener = vi.fn();
    connection.onAppLink(listener);
    connection.onAppLink(vi.fn());

    expect(listener).toHaveBeenCalledExactlyOnceWith(JOIN);
  });

  it("ignores a malformed link and one from another source", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    connection.onAppLink(listener);

    postAppLink(fake, { ...JOIN, kind: "open" });
    postAppLink(fake, { ...JOIN, token: 7 });
    postAppLink(fake, { kind: "join", server: JOIN.server });
    postAppLink(fake, "verdikt-dev://join");
    postAppLink(fake, null);
    postAppLink(fake, JOIN, createFakeWindow().window);

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("ElectronHostConnection problem reports", () => {
  it("asks the desktop app once, and hands the page what the menu asked for", () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const listener = vi.fn();
    connection.onProblemReportAsk(listener);
    connection.onProblemReportAsk(vi.fn());

    for (const ask of ["copy-diagnostics", "report", "open", null]) {
      const event = toMessageEvent({
        source: fake.window,
        data: { type: PROBLEM_REPORT_MESSAGE, ask },
        ports: [],
      });
      for (const heard of fake.listeners) {
        heard(event);
      }
    }

    expect(fake.posted).toEqual([
      { type: HOST_PORT_REQUEST },
      { type: PROBLEM_REPORT_REQUEST },
    ]);
    expect(listener.mock.calls).toEqual([["copy-diagnostics"], ["report"]]);
  });
});

describe("the request of a failed call", () => {
  it("has the id and the procedure the host received", async () => {
    const headers: unknown[] = [];
    const fake = createFakeWindow();
    const connection = connect(fake);
    const { port1, port2 } = new MessageChannel();
    const handler = new RPCHandler(
      {
        system: {
          info: procedures.handler(() => {
            throw new Error("boom");
          }),
        },
      },
      {
        interceptors: [
          async ({ request, next }) => {
            headers.push(request.headers[REQUEST_ID_HEADER]);
            return next();
          },
        ],
      },
    );
    handler.upgrade(port2);
    port2.start();
    fake.deliver(port1);

    const error: unknown = await connection.client.system
      .info()
      .catch((caught: unknown) => caught);

    const request = failedRequestOf(error);
    expect(request?.procedure).toBe("system.info");
    expect(headers).toEqual([request?.requestId]);
  });

  it("has the id of the stream that broke after it started", async () => {
    const headers: unknown[] = [];
    const fake = createFakeWindow();
    const connection = connect(fake);
    const os = implement({ sync: { watchStatus: syncContract.watchStatus } });
    const router = os.router({
      sync: {
        watchStatus: os.sync.watchStatus.handler(async function* () {
          yield {
            orgId: null,
            status: { state: "solo" as const },
            pulled: 0,
            next: 1,
            unsent: { count: 0, waiting: 0, version: 0, trouble: false },
            unsentElsewhere: [],
            live: true,
            restored: null,
          };
          await Promise.reject(new Error("boom"));
        }),
      },
    });
    const served = servePort((port) => {
      new RPCHandler(router, {
        interceptors: [
          async ({ request, next }) => {
            headers.push(request.headers[REQUEST_ID_HEADER]);
            return next();
          },
        ],
      }).upgrade(port, { context: {} });
    });
    fake.deliver(served.port);
    const stream = await connection.client.sync.watchStatus({ after: 0 });
    await stream.next();

    const error: unknown = await stream
      .next()
      .catch((caught: unknown) => caught);

    const request = failedRequestOf(error);
    expect(request?.procedure).toBe("sync.watchStatus");
    expect(headers).toEqual([request?.requestId]);
  });

  it("is unknown for an error that came from no call", () => {
    expect(failedRequestOf(new Error("local"))).toBeNull();
    expect(failedRequestOf("text")).toBeNull();
  });
});

describe("a call the host was answering when it died", () => {
  it("fails with HostConnectionLostError, since its outcome is unknown", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const host = bareHost();
    fake.deliver(host.port);
    const pending = connection.client.system.info();
    await settle();
    expect(host.received).not.toHaveLength(0);

    host.die();

    await expect(pending).rejects.toSatisfy(isHostConnectionLost);
    expect(connection.status()).toBe("reconnecting");
  });

  it("fails with HostConnectionLostError when a new port replaces the one it was sent on", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    fake.deliver(bareHost().port);
    const pending = connection.client.system.info();
    await settle();

    fake.deliver(serveHost("2.0.0").port);

    await expect(pending).rejects.toSatisfy(isHostConnectionLost);
  });

  it("fails with HostConnectionLostError when a new port replaces it, though a browser tells only the other side of a closed port", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    fake.deliver(closingLikeABrowser(bareHost().port));
    const pending = connection.client.system.info();
    await settle();

    fake.deliver(serveHost("2.0.0").port);

    await expect(pending).rejects.toSatisfy(isHostConnectionLost);
  });

  it("fails with the caller's own abort when the caller aborts just before the port closes", async () => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    fake.deliver(bareHost().port);
    const caller = new AbortController();
    const pending = connection.client.system.info(undefined, {
      signal: caller.signal,
    });
    await settle();

    caller.abort();
    fake.deliver(serveHost("2.0.0").port);

    await expect(pending).rejects.not.toSatisfy(isHostConnectionLost);
  });
});

describe("a stream the host was sending when it died", () => {
  it.each([
    ["the host closes the port on its side", (host: ServedHost) => host.die()],
    [
      "a new port replaces it, though a browser tells only the other side of a closed port",
      (_host: ServedHost, fake: FakeWindow) =>
        fake.deliver(serveHost("2").port),
    ],
  ])("fails with HostConnectionLostError when %s", async (_, lose) => {
    const fake = createFakeWindow();
    const connection = connect(fake);
    const host = streamingHost();
    fake.deliver(closingLikeABrowser(host.port));
    const stream = await connection.client.sync.watchStatus({ after: 0 });
    await expect(stream.next()).resolves.toMatchObject({ done: false });
    const pending = stream.next();

    lose(host, fake);

    await expect(pending).rejects.toSatisfy(isHostConnectionLost);
  });
});

function streamingHost(): ServedHost {
  const os = implement({ sync: { watchStatus: syncContract.watchStatus } });
  const router = os.router({
    sync: {
      watchStatus: os.sync.watchStatus.handler(async function* () {
        yield {
          orgId: null,
          status: { state: "solo" as const },
          pulled: 0,
          next: 1,
          unsent: { count: 0, waiting: 0, version: 0, trouble: false },
          unsentElsewhere: [],
          live: true,
          restored: null,
        };
        await new Promise<never>(() => {});
      }),
    },
  });
  return servePort((port) => {
    new RPCHandler(router).upgrade(port, { context: {} });
  });
}

describe("isHostConnectionLost", () => {
  it("recognises the error of a call cut short by the host's death", () => {
    expect(isHostConnectionLost(new HostConnectionLostError())).toBe(true);
  });

  it.each([
    ["a host unavailable error", new HostUnavailableError()],
    ["a plain error", new Error("host gone")],
    ["an oRPC error", new ORPCError("INTERNAL_SERVER_ERROR")],
  ])("rejects %s", (_name, error) => {
    expect(isHostConnectionLost(error)).toBe(false);
  });
});

describe("isHostUnavailable", () => {
  it("recognises the error a lost host gives", () => {
    expect(isHostUnavailable(new HostUnavailableError())).toBe(true);
  });

  it.each([
    ["a plain error", new Error("host gone")],
    ["an oRPC error", new ORPCError("INTERNAL_SERVER_ERROR")],
    ["not an error", "host gone"],
  ])("rejects %s", (_name, error) => {
    expect(isHostUnavailable(error)).toBe(false);
  });
});

describe("exceptionCodeOf", () => {
  it("reads a known code", () => {
    expect(exceptionCodeOf(new ORPCError("GENERIC.ARGUMENT_INVALID"))).toBe(
      "GENERIC.ARGUMENT_INVALID",
    );
  });

  it.each([
    [
      "an oRPC code that is not an exception code",
      new ORPCError("BAD_REQUEST"),
    ],
    ["an unknown code", new ORPCError("OFF.CATALOGUE")],
    [
      "a plain error with a code",
      Object.assign(new Error("x"), { code: "GENERIC.ARGUMENT_INVALID" }),
    ],
    ["not an error", "GENERIC.ARGUMENT_INVALID"],
    ["null", null],
  ])("returns null for %s", (_name, error) => {
    expect(exceptionCodeOf(error)).toBeNull();
  });
});

import {
  HOST_CONNECT,
  HOST_SHUTDOWN,
  isParentToHostMessage,
} from "@repo/host/host-protocol";
import {
  createParentChannel,
  ParentWatch,
} from "@repo/host/transport/parent-channel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PARENT_PID = 4242;

class FakeProcessTable {
  public parentPid = PARENT_PID;
  public readonly alive = new Set([PARENT_PID]);

  public killParent(): void {
    this.alive.delete(PARENT_PID);
  }
}

class FakeTimer {
  public tick: (() => void) | null = null;
  public intervalMs: number | null = null;
  public stopped = false;

  public repeat = (tick: () => void, intervalMs: number) => {
    this.tick = tick;
    this.intervalMs = intervalMs;
    return { stop: () => (this.stopped = true) };
  };

  public fire(): void {
    this.tick?.();
  }
}

function watchWith(table: FakeProcessTable, timer: FakeTimer): ParentWatch {
  return new ParentWatch({
    intervalMs: 250,
    readParentPid: () => table.parentPid,
    isAlive: (pid) => table.alive.has(pid),
    repeat: timer.repeat,
  });
}

describe("ParentWatch", () => {
  it("polls at its interval and stays quiet while the parent lives", () => {
    const table = new FakeProcessTable();
    const timer = new FakeTimer();
    const lost = vi.fn();

    watchWith(table, timer).onLost(lost);
    timer.fire();
    timer.fire();

    expect(timer.intervalMs).toBe(250);
    expect(lost).not.toHaveBeenCalled();
    expect(timer.stopped).toBe(false);
  });

  it("reports the loss once the process is reparented", () => {
    const table = new FakeProcessTable();
    const timer = new FakeTimer();
    const lost = vi.fn();
    watchWith(table, timer).onLost(lost);

    table.parentPid = 1;
    timer.fire();
    timer.fire();

    expect(lost).toHaveBeenCalledOnce();
    expect(timer.stopped).toBe(true);
  });

  it("reports the loss when the parent is gone but the pid is unchanged", () => {
    const table = new FakeProcessTable();
    const timer = new FakeTimer();
    const lost = vi.fn();
    watchWith(table, timer).onLost(lost);

    table.killParent();
    timer.fire();

    expect(lost).toHaveBeenCalledOnce();
  });

  it("compares against the parent it saw when it was created", () => {
    const table = new FakeProcessTable();
    const watch = watchWith(table, new FakeTimer());

    table.parentPid = 7;
    table.alive.add(7);

    expect(watch.isLost()).toBe(true);
  });
});

type Deliver = (message: unknown) => void;

const WATCH_MS = 1000;
const realSend = process.send?.bind(process);

function errno(code: string): Error {
  return Object.assign(new Error(code), { code });
}

function electronParent(): Deliver {
  let listener: ((event: { data: unknown; ports: [] }) => void) | null = null;
  Reflect.set(process, "parentPort", {
    on: (_event: string, added: NonNullable<typeof listener>) => {
      listener = added;
    },
    postMessage: () => undefined,
  });
  return (data) => listener?.({ data, ports: [] });
}

function forkParent(): Deliver {
  const inherited = process.listeners("message");
  Reflect.deleteProperty(process, "parentPort");
  Reflect.set(process, "send", () => true);
  return (message) => {
    for (const listener of process.listeners("message")) {
      if (!inherited.includes(listener)) listener(message, undefined);
    }
  };
}

describe.each([
  ["electron", electronParent],
  ["fork", forkParent],
])("createParentChannel under a %s parent", (_name, parent) => {
  let onMessage: NodeJS.MessageListener[];
  let onDisconnect: NodeJS.DisconnectListener[];

  beforeEach(() => {
    vi.useFakeTimers();
    onMessage = process.listeners("message");
    onDisconnect = process.listeners("disconnect");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Reflect.deleteProperty(process, "parentPort");
    Reflect.set(process, "send", realSend);
    for (const listener of process.listeners("message")) {
      if (!onMessage.includes(listener)) process.off("message", listener);
    }
    for (const listener of process.listeners("disconnect")) {
      if (!onDisconnect.includes(listener)) {
        process.off("disconnect", listener);
      }
    }
  });

  it("passes on protocol messages and drops any other", () => {
    const deliver = parent();
    const listener = vi.fn();
    createParentChannel(isParentToHostMessage).onMessage(listener);

    deliver({ type: "verdikt:host:unknown" });
    deliver("noise");
    deliver({ type: HOST_CONNECT });
    deliver({ type: HOST_SHUTDOWN });

    expect(listener.mock.calls.map(([message]) => message)).toEqual([
      { type: HOST_CONNECT },
      { type: HOST_SHUTDOWN },
    ]);
  });

  it("watches the parent without keeping the process alive for it", () => {
    parent();
    const watched = vi.spyOn(globalThis, "setInterval");
    createParentChannel(isParentToHostMessage).onParentLost(() => undefined);

    expect(watched).toHaveBeenCalledOnce();
    const timer = watched.mock.results[0]?.value as NodeJS.Timeout;
    expect(timer.hasRef()).toBe(false);
  });

  it("keeps a parent it may not signal, and loses one that is gone", () => {
    parent();
    const kill = vi.spyOn(process, "kill");
    const lost = vi.fn();
    createParentChannel(isParentToHostMessage).onParentLost(lost);

    kill.mockReturnValue(true);
    vi.advanceTimersByTime(WATCH_MS);
    expect(kill).toHaveBeenCalledWith(process.ppid, 0);
    kill.mockImplementation(() => {
      throw errno("EPERM");
    });
    vi.advanceTimersByTime(WATCH_MS);
    expect(lost).not.toHaveBeenCalled();

    kill.mockImplementation(() => {
      throw errno("ESRCH");
    });
    vi.advanceTimersByTime(WATCH_MS);
    expect(lost).toHaveBeenCalledOnce();
  });
});

describe("what a parent channel sends, and how it learns the parent is gone", () => {
  const inherited = process.listeners("disconnect");

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(process, "parentPort");
    Reflect.set(process, "send", realSend);
    for (const listener of process.listeners("disconnect")) {
      if (!inherited.includes(listener)) process.off("disconnect", listener);
    }
  });

  it("posts to an Electron parent", () => {
    const post = vi.fn();
    Reflect.set(process, "parentPort", {
      on: () => undefined,
      postMessage: post,
    });

    createParentChannel(isParentToHostMessage).send({ type: "ready" });

    expect(post).toHaveBeenCalledExactlyOnceWith({ type: "ready" });
  });

  it.each([
    ["is no object", 3],
    ["cannot be listened to", { postMessage: () => undefined }],
    ["cannot be posted to", { on: () => undefined }],
  ])("sends to the fork parent when the parent port %s", (_name, port) => {
    const send = vi.fn();
    Reflect.set(process, "parentPort", port);
    Reflect.set(process, "send", send);

    createParentChannel(isParentToHostMessage).send({ type: "ready" });

    expect(send).toHaveBeenCalledOnce();
  });

  it("sends to a fork parent, and does not crash when it is already gone", () => {
    const send = vi.fn(
      (_message: unknown, done: (error: Error | null) => void) => {
        done(errno("ERR_IPC_CHANNEL_CLOSED"));
      },
    );
    Reflect.set(process, "send", send);

    createParentChannel(isParentToHostMessage).send({ type: "ready" });

    expect(send).toHaveBeenCalledExactlyOnceWith(
      { type: "ready" },
      expect.any(Function),
    );
  });

  it("loses a fork parent as soon as it disconnects, without waiting for a poll", () => {
    Reflect.set(process, "send", () => true);
    const lost = vi.fn();
    createParentChannel(isParentToHostMessage).onParentLost(lost);

    for (const listener of process.listeners("disconnect")) {
      if (!inherited.includes(listener)) listener();
    }

    expect(lost).toHaveBeenCalledOnce();
  });

  it("writes one line of JSON per message when it was started by hand, and loses no one", () => {
    Reflect.set(process, "send", undefined);
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const channel = createParentChannel(isParentToHostMessage);
    const lost = vi.fn();
    channel.onMessage(() => undefined);
    channel.onParentLost(lost);

    channel.send({ type: "ready", text: "two\nlines" });

    expect(write.mock.calls).toEqual([
      ['{"type":"ready","text":"two\\nlines"}\n'],
    ]);
    expect(lost).not.toHaveBeenCalled();
  });
});

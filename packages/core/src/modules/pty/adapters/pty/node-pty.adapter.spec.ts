import { NodePtyAdapter } from "@repo/core/modules/pty/adapters/pty/node-pty.adapter";
import type { PtySpawnInput } from "@repo/core/modules/pty/adapters/pty/pty.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import type { IPty } from "node-pty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const INPUT: PtySpawnInput = {
  command: "/bin/cat",
  args: [],
  cwd: "/work",
  env: {},
  size: { cols: 80, rows: 24 },
};

interface RecordedPty {
  calls: string[];
  dataListeners: number;
  socket: { destroyed: boolean };
  exit: (event: { exitCode: number; signal?: number }) => void;
  pty: IPty;
}

function recordedPty(): RecordedPty {
  const calls: string[] = [];
  const socket = { destroyed: false };
  const pty: Partial<IPty> & { fd: number; _socket: typeof socket } = {
    pid: 4242,
    fd: -1,
    _socket: socket,
    resize: () => calls.push("resize"),
    pause: () => calls.push("pause"),
    resume: () => calls.push("resume"),
    onData: () => {
      recorded.dataListeners += 1;
      return { dispose: () => {} };
    },
    onExit: (listener) => {
      recorded.exit = listener;
      return { dispose: () => {} };
    },
  };
  const recorded: RecordedPty = {
    calls,
    dataListeners: 0,
    socket,
    exit: () => {},
    pty: pty as IPty,
  };
  return recorded;
}

function adapterOver(
  recorded: RecordedPty,
  ended: (pid: number) => boolean = () => false,
): {
  adapter: NodePtyAdapter;
  loads: () => number;
  logger: FakeLoggerAdapter;
} {
  const logger = new FakeLoggerAdapter();
  let loads = 0;
  const adapter = new NodePtyAdapter(
    logger,
    () => {
      loads += 1;
      return { spawn: () => recorded.pty };
    },
    ended,
  );
  return { adapter, loads: () => loads, logger };
}

const END_WATCH_MS = 15;

describe("NodePtyAdapter", () => {
  it("throws when node-pty no longer shows its descriptor", () => {
    const recorded = recordedPty();
    Reflect.deleteProperty(recorded.pty, "_socket");

    expect(() => adapterOver(recorded).adapter.spawn(INPUT)).toThrow(
      "node-pty does not show its descriptor",
    );
  });

  it("throws when the loaded module has no spawn", () => {
    const adapter = new NodePtyAdapter(new FakeLoggerAdapter(), () => ({}));

    expect(() => adapter.spawn(INPUT)).toThrow("node-pty has no spawn");
  });

  it("loads node-pty once for every pty it makes", () => {
    const { adapter, loads } = adapterOver(recordedPty());

    adapter.spawn(INPUT);
    adapter.spawn(INPUT);

    expect(loads()).toBe(1);
  });

  it("gives the number of a signal it cannot name", async () => {
    const recorded = recordedPty();
    const pty = adapterOver(recorded).adapter.spawn(INPUT);

    recorded.exit({ exitCode: 0, signal: 250 });

    await expect(pty.exited).resolves.toEqual({
      code: null,
      signal: "250",
      error: null,
    });
  });

  it("passes nothing on to the terminal once disposed", () => {
    const recorded = recordedPty();
    const { adapter, logger } = adapterOver(recorded);
    const pty = adapter.spawn(INPUT);

    pty.dispose();
    pty.write("after\r");
    pty.resize({ cols: 100, rows: 30 });
    pty.pause();
    pty.resume();
    pty.onData(() => {});

    expect(recorded.calls).toEqual([]);
    expect(logger.entries).toEqual([]);
    expect(recorded.dataListeners).toBe(0);
  });
});

describe("NodePtyAdapter once its program ended", () => {
  it("passes nothing on to the terminal, whose descriptor may already be another's", () => {
    const recorded = recordedPty();
    const { adapter, logger } = adapterOver(recorded);
    const pty = adapter.spawn(INPUT);

    recorded.exit({ exitCode: 0 });
    pty.write("after\r");
    pty.resize({ cols: 100, rows: 30 });
    pty.pause();
    pty.resume();

    expect(recorded.calls).toEqual([]);
    expect(logger.entries).toEqual([]);
  });

  it("passes nothing on once the descriptor closed, before the exit is known", () => {
    const recorded = recordedPty();
    const { adapter, logger } = adapterOver(recorded);
    const pty = adapter.spawn(INPUT);

    recorded.socket.destroyed = true;
    pty.write("after\r");
    pty.resize({ cols: 100, rows: 30 });

    expect(recorded.calls).toEqual([]);
    expect(logger.entries).toEqual([]);
  });

  it("lets any failure of a resize through", () => {
    const recorded = recordedPty();
    recorded.pty.resize = () => {
      throw new Error("ioctl(2) failed, ENOTTY");
    };
    const pty = adapterOver(recorded).adapter.spawn(INPUT);

    expect(() => {
      pty.resize({ cols: 100, rows: 30 });
    }).toThrow("ENOTTY");
  });
});

describe("NodePtyAdapter while paused", () => {
  let programEnded: boolean;
  let probed: number[];

  beforeEach(() => {
    vi.useFakeTimers();
    programEnded = false;
    probed = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function pausedPty(): {
    recorded: RecordedPty;
    pty: ReturnType<NodePtyAdapter["spawn"]>;
  } {
    const recorded = recordedPty();
    const pty = adapterOver(recorded, (pid) => {
      probed.push(pid);
      return programEnded;
    }).adapter.spawn(INPUT);
    pty.pause();
    return { recorded, pty };
  }

  it("resumes reading once its program has ended, so the output it held is not lost", () => {
    const { recorded } = pausedPty();

    vi.advanceTimersByTime(END_WATCH_MS * 2);
    expect(recorded.calls).toEqual(["pause"]);
    programEnded = true;
    vi.advanceTimersByTime(END_WATCH_MS);

    expect(recorded.calls).toEqual(["pause", "resume"]);
    expect(probed.every((pid) => pid === 4242)).toBe(true);
    vi.advanceTimersByTime(END_WATCH_MS * 4);
    expect(recorded.calls).toEqual(["pause", "resume"]);
  });

  it("probes every 15 ms, well inside the 200 ms node-pty waits before it drops what it held", () => {
    pausedPty();

    vi.advanceTimersByTime(END_WATCH_MS * 10);

    expect(probed).toHaveLength(10);
  });

  it("pauses once however often it is asked, and leaves no probe behind once resumed", () => {
    const { recorded, pty } = pausedPty();

    pty.pause();
    pty.resume();
    vi.advanceTimersByTime(END_WATCH_MS * 4);

    expect(recorded.calls).toEqual(["pause", "resume"]);
    expect(probed).toEqual([]);
  });

  it("pauses again when asked after it resumed on its own", () => {
    const { recorded, pty } = pausedPty();
    programEnded = true;
    vi.advanceTimersByTime(END_WATCH_MS);
    programEnded = false;

    pty.pause();
    vi.advanceTimersByTime(END_WATCH_MS * 2);

    expect(recorded.calls).toEqual(["pause", "resume", "pause"]);
    expect(probed).toHaveLength(3);
  });

  it("stops watching once resumed, exited or disposed", () => {
    const resumed = pausedPty();
    resumed.pty.resume();
    const exited = pausedPty();
    exited.recorded.exit({ exitCode: 0 });
    const disposed = pausedPty();
    disposed.pty.dispose();

    vi.advanceTimersByTime(END_WATCH_MS * 4);

    expect(probed).toEqual([]);
  });
});

describe("NodePtyAdapter's probe", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not keep the process alive while its terminal is paused", () => {
    const realSetInterval = globalThis.setInterval;
    const handles: NodeJS.Timeout[] = [];
    vi.spyOn(globalThis, "setInterval").mockImplementation(
      (callback, delay) => {
        const handle = realSetInterval(callback, delay);
        handles.push(handle);
        return handle;
      },
    );
    const pty = adapterOver(recordedPty()).adapter.spawn(INPUT);

    pty.pause();

    expect(handles.map((handle) => handle.hasRef())).toEqual([false]);
    pty.dispose();
  });
});

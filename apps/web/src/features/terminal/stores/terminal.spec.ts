import { ORPCError } from "@orpc/client";
import type { TerminalExit, TerminalHandle } from "@repo/sdk/terminal-channel";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  readTerminals,
  rememberTerminal,
} from "~/features/terminal/lib/terminal-ids";
import type * as TerminalStore from "~/features/terminal/stores/terminal";

const PLACE = "0190a3c2-7b1e-7c00-8000-0000000000aa";

type Store = typeof TerminalStore;

type FakeHandle = TerminalHandle & {
  exit(exit: TerminalExit): void;
  lose(): void;
  closed: number;
  visibility: boolean[];
  readonly listening: number;
};

let store: Store;

async function loadStore(): Promise<void> {
  vi.resetModules();
  store = await import("~/features/terminal/stores/terminal");
}

beforeEach(async () => {
  sessionStorage.clear();
  await loadStore();
});

function fakeHandle(terminalId: string): FakeHandle {
  const exits = new Set<(exit: TerminalExit) => void>();
  const losses = new Set<() => void>();
  const handle: FakeHandle = {
    terminalId,
    closed: 0,
    visibility: [],
    get listening() {
      return exits.size + losses.size;
    },
    input: vi.fn(),
    acknowledge: vi.fn(),
    setVisible(visible) {
      handle.visibility.push(visible);
    },
    resize: vi.fn(async () => undefined),
    onOutput: () => () => undefined,
    onSnapshot: () => () => undefined,
    onExit(listener) {
      exits.add(listener);
      return () => exits.delete(listener);
    },
    onLost(listener) {
      losses.add(listener);
      return () => losses.delete(listener);
    },
    async close() {
      handle.closed += 1;
    },
    exit(exit) {
      for (const listener of exits) listener(exit);
    },
    lose() {
      for (const listener of losses) listener();
    },
  };
  return handle;
}

function readTerminalIds(): string[] {
  return readTerminals().map(({ terminalId }) => terminalId);
}

function renderStore(place = PLACE) {
  return renderHook(() => ({
    actions: store.useTerminalActions(),
    shown: store.useShownTerminalId(place),
    opening: store.useTerminalOpening(place),
    ending: store.useTerminalEnding(place),
    restoring: store.useTerminalRestoring(place),
    handle: store.useTerminalHandle("t1"),
  }));
}

it("holds no terminal and no ending at first", () => {
  const { result } = renderStore();

  expect(result.current.shown).toBeUndefined();
  expect(result.current.opening).toBe(false);
  expect(result.current.ending).toBeUndefined();
});

it("shows the terminal it opened, by its id", async () => {
  const { result } = renderStore();
  const handle = fakeHandle("t1");

  await act(() => result.current.actions.open(PLACE, async () => handle));

  expect(result.current.shown).toBe("t1");
  expect(result.current.handle).toBe(handle);
  expect(result.current.opening).toBe(false);
});

it("is opening while the host has not answered", async () => {
  const { result } = renderStore();
  const { promise: opened, resolve: answer } =
    Promise.withResolvers<TerminalHandle>();

  let open: Promise<void> = Promise.resolve();
  act(() => {
    open = result.current.actions.open(PLACE, () => opened);
  });
  expect(result.current.opening).toBe(true);

  await act(async () => {
    answer(fakeHandle("t1"));
    await open;
  });
  expect(result.current.opening).toBe(false);
});

it("forgets a terminal whose program exited, keeps how it ended, and closes it", async () => {
  const { result } = renderStore();
  const handle = fakeHandle("t1");
  await act(() => result.current.actions.open(PLACE, async () => handle));

  act(() => {
    handle.exit({ code: 3, signal: null });
  });

  expect(result.current.shown).toBeUndefined();
  expect(result.current.handle).toBeUndefined();
  expect(result.current.ending).toEqual({
    kind: "exited",
    exit: { code: 3, signal: null },
  });
  expect(handle.closed).toBe(1);
});

it("forgets a lost terminal and says it was lost", async () => {
  const { result } = renderStore();
  const handle = fakeHandle("t1");
  await act(() => result.current.actions.open(PLACE, async () => handle));

  act(() => {
    handle.lose();
  });

  expect(result.current.shown).toBeUndefined();
  expect(result.current.ending).toEqual({ kind: "lost" });
});

it("says the limit was reached when the host refuses a 65th terminal", async () => {
  const { result } = renderStore();

  await act(() =>
    result.current.actions.open(PLACE, async () => {
      throw new ORPCError("TERMINAL.LIMIT_REACHED");
    }),
  );

  expect(result.current.shown).toBeUndefined();
  expect(result.current.opening).toBe(false);
  expect(result.current.ending).toEqual({
    kind: "refused",
    code: "TERMINAL.LIMIT_REACHED",
  });
});

it("calls any other refusal unexpected", async () => {
  const { result } = renderStore();

  await act(() =>
    result.current.actions.open(PLACE, async () => {
      throw new Error("the Verdikt host is not running");
    }),
  );

  expect(result.current.ending).toEqual({
    kind: "refused",
    code: "unexpected",
  });
});

it("clears the last ending when a new terminal opens", async () => {
  const { result } = renderStore();
  const first = fakeHandle("t1");
  await act(() => result.current.actions.open(PLACE, async () => first));
  act(() => {
    first.lose();
  });

  await act(() =>
    result.current.actions.open(PLACE, async () => fakeHandle("t2")),
  );

  expect(result.current.ending).toBeUndefined();
  expect(result.current.shown).toBe("t2");
});

it("keeps every terminal by its own id", async () => {
  const { result } = renderStore();
  const first = fakeHandle("t1");
  const second = fakeHandle("t2");
  await act(() => result.current.actions.open(PLACE, async () => first));
  await act(() => result.current.actions.open(PLACE, async () => second));

  act(() => {
    first.exit({ code: 0, signal: null });
  });

  expect(result.current.shown).toBe("t2");
  expect(result.current.handle).toBeUndefined();
});

it("keeps the terminal a newer handle follows when the handle it replaced is lost or exits", async () => {
  const { result } = renderStore();
  const replaced = fakeHandle("t1");
  const current = fakeHandle("t1");
  await act(() => result.current.actions.open(PLACE, async () => replaced));
  await act(() => result.current.actions.open(PLACE, async () => current));

  act(() => {
    replaced.lose();
    replaced.exit({ code: 1, signal: null });
  });

  expect(result.current.shown).toBe("t1");
  expect(result.current.handle).toBe(current);
  expect(result.current.ending).toBeUndefined();
  expect(current.closed).toBe(0);
  expect(readTerminalIds()).toEqual(["t1"]);
});

it("stops listening to a handle once its terminal ended or was replaced", async () => {
  const { result } = renderStore();
  const replaced = fakeHandle("t1");
  const current = fakeHandle("t1");
  await act(() => result.current.actions.open(PLACE, async () => replaced));
  await act(() => result.current.actions.open(PLACE, async () => current));

  act(() => {
    current.lose();
  });

  expect(replaced.listening).toBe(0);
  expect(current.listening).toBe(0);
});

it("ends a terminal whose handle had already exited before the store followed it", async () => {
  const { result } = renderStore();
  const handle = fakeHandle("t1");
  const follow = handle.onExit.bind(handle);
  handle.onExit = (listener) => {
    const stop = follow(listener);
    listener({ code: 2, signal: null });
    return stop;
  };

  await act(() => result.current.actions.open(PLACE, async () => handle));

  expect(result.current.shown).toBeUndefined();
  expect(result.current.ending).toEqual({
    kind: "exited",
    exit: { code: 2, signal: null },
  });
  expect(handle.closed).toBe(1);
  expect(handle.listening).toBe(0);
  expect(readTerminalIds()).toEqual([]);
});

it("remembers the terminal it opened, for the page that comes after a reload", async () => {
  const { result } = renderStore();

  await act(() =>
    result.current.actions.open(PLACE, async () => fakeHandle("t1")),
  );

  expect(readTerminalIds()).toEqual(["t1"]);
});

it("forgets the terminal once it ended", async () => {
  const { result } = renderStore();
  const handle = fakeHandle("t1");
  await act(() => result.current.actions.open(PLACE, async () => handle));

  act(() => {
    handle.exit({ code: 0, signal: null });
  });

  expect(readTerminalIds()).toEqual([]);
});

describe("by place", () => {
  const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";

  it("shows each place its own terminal, opening and ending", async () => {
    const { result: other } = renderStore();
    const { result: task } = renderStore(TASK);
    const { promise: opened, resolve: answer } =
      Promise.withResolvers<TerminalHandle>();
    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = task.current.actions.open(TASK, () => opened);
    });
    expect(task.current.opening).toBe(true);
    expect(other.current.opening).toBe(false);

    await act(async () => {
      answer(fakeHandle("t1"));
      await opening;
    });
    await act(() =>
      other.current.actions.open(PLACE, async () => {
        throw new ORPCError("TERMINAL.LIMIT_REACHED");
      }),
    );

    expect(task.current.shown).toBe("t1");
    expect(other.current.shown).toBeUndefined();
    expect(task.current.ending).toBeUndefined();
    expect(other.current.ending).toEqual({
      kind: "refused",
      code: "TERMINAL.LIMIT_REACHED",
    });
    expect(readTerminals()).toEqual([{ terminalId: "t1", place: TASK }]);
  });

  it("says a task's shell was refused until its launch passed", async () => {
    const { result } = renderStore(TASK);

    await act(() =>
      result.current.actions.open(TASK, async () => {
        throw new ORPCError("SCRIPT.LAUNCH_NOT_PASSED");
      }),
    );

    expect(result.current.ending).toEqual({
      kind: "refused",
      code: "SCRIPT.LAUNCH_NOT_PASSED",
    });
  });

  it.each([
    ["TERMINAL.LIMIT_REACHED", new ORPCError("TERMINAL.LIMIT_REACHED")],
    ["SCRIPT.LAUNCH_NOT_PASSED", new ORPCError("SCRIPT.LAUNCH_NOT_PASSED")],
    ["TASK.OFF", new ORPCError("TASK.OFF")],
    [
      "CLAUDE_CODE.MODEL_NOT_LISTED",
      new ORPCError("CLAUDE_CODE.MODEL_NOT_LISTED"),
    ],
    [
      "CLAUDE_ACCOUNT.UNAVAILABLE",
      new ORPCError("CLAUDE_ACCOUNT.UNAVAILABLE", {
        defined: true,
        data: {
          accountId: "work",
          accountName: "Work",
          level: "task",
          reason: "signed-out",
        },
      }),
    ],
    ["unexpected", new Error("boom")],
  ])(
    "opens a place's terminal again after the host refused it (%s), and keeps the refusal until then",
    async (code, refusal) => {
      const { result } = renderStore(TASK);
      const start = vi
        .fn<() => Promise<TerminalHandle>>()
        .mockRejectedValueOnce(refusal)
        .mockResolvedValueOnce(fakeHandle("t1"));

      await act(() => result.current.actions.openIfNone(TASK, start));
      expect(result.current.ending).toEqual({ kind: "refused", code });
      await act(() => result.current.actions.openIfNone(TASK, start));

      expect(start).toHaveBeenCalledTimes(2);
      expect(result.current.shown).toBe("t1");
      expect(result.current.ending).toBeUndefined();
    },
  );

  it("opens a place's terminal again after it was lost", async () => {
    const { result } = renderStore(TASK);
    const lost = fakeHandle("t1");
    const start = vi
      .fn<() => Promise<TerminalHandle>>()
      .mockResolvedValueOnce(lost)
      .mockResolvedValueOnce(fakeHandle("t2"));
    await act(() => result.current.actions.openIfNone(TASK, start));
    act(() => {
      lost.lose();
    });

    await act(() => result.current.actions.openIfNone(TASK, start));

    expect(start).toHaveBeenCalledTimes(2);
    expect(result.current.shown).toBe("t2");
  });

  it("opens a place's terminal only when the place has none, is not opening one and saw none exit", async () => {
    const { result } = renderStore(TASK);
    const handle = fakeHandle("t1");
    const start = vi.fn(async () => handle);

    await act(() =>
      Promise.all([
        result.current.actions.openIfNone(TASK, start),
        result.current.actions.openIfNone(TASK, start),
      ]),
    );
    await act(() => result.current.actions.openIfNone(TASK, start));
    act(() => {
      handle.exit({ code: 0, signal: null });
    });
    await act(() => result.current.actions.openIfNone(TASK, start));

    expect(start).toHaveBeenCalledTimes(1);
    expect(result.current.shown).toBeUndefined();
    expect(result.current.ending).toEqual({
      kind: "exited",
      exit: { code: 0, signal: null },
    });
  });

  it("opens a place's terminal again when the last one was stopped by a signal", async () => {
    const { result } = renderStore(TASK);
    const first = fakeHandle("t1");
    const start = vi
      .fn<() => Promise<TerminalHandle>>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(fakeHandle("t2"));

    await act(() => result.current.actions.openIfNone(TASK, start));
    act(() => {
      first.exit({ code: null, signal: "SIGTERM" });
    });
    await act(() => result.current.actions.openIfNone(TASK, start));

    expect(start).toHaveBeenCalledTimes(2);
    expect(result.current.shown).toBe("t2");
  });

  it("waits for a place's terminal to come back after a reload before it opens another", async () => {
    rememberTerminal("t1", TASK);
    await loadStore();
    const { result } = renderStore(TASK);
    const start = vi.fn(async () => fakeHandle("t2"));

    await act(() => result.current.actions.openIfNone(TASK, start));
    expect(result.current.restoring).toBe(true);
    await act(() =>
      result.current.actions.restore(async () => {
        throw new ORPCError("TERMINAL.GONE");
      }),
    );
    await act(() => result.current.actions.openIfNone(TASK, start));

    expect(start).toHaveBeenCalledTimes(1);
    expect(result.current.shown).toBe("t2");
  });

  it("restores each terminal to the place it was opened in", async () => {
    rememberTerminal("t1", TASK);
    await loadStore();
    const { result: task } = renderStore(TASK);
    const { result: other } = renderStore();

    await act(() => task.current.actions.restore(async (id) => fakeHandle(id)));

    expect(task.current.shown).toBe("t1");
    expect(other.current.shown).toBeUndefined();
  });
});

describe("after a reload", () => {
  beforeEach(async () => {
    rememberTerminal("t1", PLACE);
    await loadStore();
  });

  it("is restoring the terminals the last page left, before it attaches them", () => {
    const { result } = renderStore();

    expect(result.current.restoring).toBe(true);
    expect(result.current.shown).toBeUndefined();
    expect(result.current.handle).toBeUndefined();
  });

  it("shows the terminal it attached back", async () => {
    const { result } = renderStore();
    const handle = fakeHandle("t1");
    const attach = vi.fn(async () => handle);

    await act(() => result.current.actions.restore(attach));

    expect(attach).toHaveBeenCalledWith("t1");
    expect(result.current.restoring).toBe(false);
    expect(result.current.shown).toBe("t1");
    expect(result.current.handle).toBe(handle);
    expect(readTerminalIds()).toEqual(["t1"]);
  });

  it("hides the terminal it attached back, which no view acknowledges yet", async () => {
    const { result } = renderStore();
    const handle = fakeHandle("t1");

    await act(() => result.current.actions.restore(async () => handle));

    expect(handle.visibility).toEqual([false]);
  });

  it("leaves shown a terminal a view already shows when a double restore comes back", async () => {
    const { result } = renderStore();
    const handle = fakeHandle("t1");
    const { promise: second, resolve: answerSecond } =
      Promise.withResolvers<TerminalHandle>();
    const attach = vi
      .fn<() => Promise<TerminalHandle>>()
      .mockResolvedValueOnce(handle)
      .mockReturnValueOnce(second);
    let restored: Promise<void[]> = Promise.resolve([]);
    await act(async () => {
      restored = Promise.all([
        result.current.actions.restore(attach),
        result.current.actions.restore(attach),
      ]);
    });
    result.current.handle?.setVisible(true);

    await act(async () => {
      answerSecond(handle);
      await restored;
    });

    expect(handle.visibility).toEqual([false, true]);
  });

  it("follows a terminal once when a double restore gets back the one attach the SDK shares while it is in flight", async () => {
    const { result } = renderStore();
    const handle = fakeHandle("t1");
    const inFlight = Promise.resolve(handle);
    const attach = vi.fn(async () => inFlight);

    await act(() =>
      Promise.all([
        result.current.actions.restore(attach),
        result.current.actions.restore(attach),
      ]),
    );
    expect(handle.listening).toBe(2);
    act(() => {
      handle.exit({ code: 3, signal: null });
    });

    expect(handle.closed).toBe(1);
    expect(result.current.ending).toEqual({
      kind: "exited",
      exit: { code: 3, signal: null },
    });
  });

  it("follows the end of a terminal it attached back", async () => {
    const { result } = renderStore();
    const handle = fakeHandle("t1");
    await act(() => result.current.actions.restore(async () => handle));

    act(() => {
      handle.exit({ code: 3, signal: null });
    });

    expect(result.current.shown).toBeUndefined();
    expect(result.current.ending).toEqual({
      kind: "exited",
      exit: { code: 3, signal: null },
    });
    expect(readTerminalIds()).toEqual([]);
  });

  it.each(["TERMINAL.GONE", "GENERIC.ARGUMENT_INVALID"])(
    "forgets without a word a terminal the host answers %s for",
    async (code) => {
      const { result } = renderStore();

      await act(() =>
        result.current.actions.restore(async () => {
          throw new ORPCError(code);
        }),
      );

      expect(result.current.restoring).toBe(false);
      expect(result.current.shown).toBeUndefined();
      expect(result.current.ending).toBeUndefined();
      expect(readTerminalIds()).toEqual([]);
    },
  );

  it("says the terminal was lost when attaching it fails otherwise", async () => {
    const { result } = renderStore();

    await act(() =>
      result.current.actions.restore(async () => {
        throw new Error("the Verdikt host is not running");
      }),
    );

    expect(result.current.restoring).toBe(false);
    expect(result.current.ending).toEqual({ kind: "lost" });
    expect(readTerminalIds()).toEqual([]);
  });
});

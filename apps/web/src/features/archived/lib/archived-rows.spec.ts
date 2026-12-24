import type { ArchivedList } from "@repo/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  archivedRowHeight,
  archivedRows,
  prepareWhenIdle,
} from "~/features/archived/lib/archived-rows";

const RATE_CARD = {
  id: "0190a4c0-0000-7000-8000-000000000001",
  title: "Rate card export",
  repoName: "platform",
  sessionCount: 2,
  documentCount: 4,
  onCheckout: false,
  archivedAt: "2026-11-12T12:00:00.000Z",
};

const LOGIN = {
  id: "0190a4c0-0000-7000-8000-000000000002",
  title: "Fix login redirect loop",
  repoName: "widget",
  sessionCount: 1,
  documentCount: 3,
  onCheckout: false,
  archivedAt: "2026-11-08T12:00:00.000Z",
};

const BENCHMARK = {
  id: "0190a4c0-0000-7000-8000-000000000011",
  title: "Benchmark against staging",
  taskId: "0190a4c0-0000-7000-8000-000000000021",
  taskTitle: "Rate limiting on the public API",
  repoName: "platform",
  archivedAt: "2026-11-14T12:00:00.000Z",
};

const TOGGLE = {
  id: "0190a4c0-0000-7000-8000-000000000012",
  title: "Try a CSS-only toggle",
  taskId: "0190a4c0-0000-7000-8000-000000000022",
  taskTitle: "Widget dark mode",
  repoName: "widget",
  archivedAt: "2026-11-10T12:00:00.000Z",
};

const ARCHIVED: ArchivedList = {
  tasks: [RATE_CARD, LOGIN],
  sessions: [BENCHMARK, TOGGLE],
};

describe("archivedRows", () => {
  it("lists every task then every session, each under a label with its count", () => {
    expect(archivedRows(ARCHIVED, "")).toEqual([
      { kind: "label", section: "tasks", count: 2 },
      { kind: "task", task: RATE_CARD, nameMarks: [] },
      { kind: "task", task: LOGIN, nameMarks: [] },
      { kind: "label", section: "sessions", count: 2 },
      { kind: "session", session: BENCHMARK, nameMarks: [], contextMarks: [] },
      { kind: "session", session: TOGGLE, nameMarks: [], contextMarks: [] },
    ]);
  });

  it("keeps the matching rows, counts them, and finds a session by its task", () => {
    expect(archivedRows(ARCHIVED, "rate")).toEqual([
      { kind: "label", section: "tasks", count: 1 },
      { kind: "task", task: RATE_CARD, nameMarks: [[0, 4]] },
      { kind: "label", section: "sessions", count: 1 },
      {
        kind: "session",
        session: BENCHMARK,
        nameMarks: [],
        contextMarks: [[0, 4]],
      },
    ]);
  });

  it("marks the name of a session apart from its task", () => {
    expect(archivedRows(ARCHIVED, "toggle")).toEqual([
      { kind: "label", section: "sessions", count: 1 },
      {
        kind: "session",
        session: TOGGLE,
        nameMarks: [[15, 21]],
        contextMarks: [],
      },
    ]);
  });

  it("leaves out a section with no row, and has no row when nothing matches", () => {
    expect(archivedRows(ARCHIVED, "login")).toEqual([
      { kind: "label", section: "tasks", count: 1 },
      { kind: "task", task: LOGIN, nameMarks: [[4, 9]] },
    ]);
    expect(archivedRows(ARCHIVED, "zzgl")).toEqual([]);
    expect(archivedRows({ tasks: [], sessions: [] }, "")).toEqual([]);
  });
});

describe("archivedRowHeight", () => {
  it("leaves the Sessions label a gap above it that the Tasks label does not have", () => {
    const tasks = archivedRowHeight({
      kind: "label",
      section: "tasks",
      count: 1,
    });
    const sessions = archivedRowHeight({
      kind: "label",
      section: "sessions",
      count: 1,
    });

    expect(sessions - tasks).toBe(12);
  });
});

describe("prepareWhenIdle", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("prepares every row over as many idle slices as it takes, and stops when cancelled", () => {
    const idle: (() => void)[] = [];
    vi.stubGlobal("requestIdleCallback", (run: () => void) => {
      idle.push(run);
      return idle.length;
    });
    vi.stubGlobal("cancelIdleCallback", vi.fn());
    const clock = { now: 0 };
    vi.spyOn(performance, "now").mockImplementation(() => {
      clock.now += 5;
      return clock.now;
    });
    const fresh: ArchivedList = {
      tasks: [{ ...RATE_CARD }, { ...LOGIN }],
      sessions: [{ ...BENCHMARK }, { ...TOGGLE }],
    };

    function slicesToPrepare(): number {
      let slices = 0;
      prepareWhenIdle(fresh);
      while (idle.length > 0) {
        slices += 1;
        idle.shift()?.();
      }
      return slices;
    }

    expect(slicesToPrepare()).toBeGreaterThan(1);
    expect(slicesToPrepare()).toBe(1);
    prepareWhenIdle({ tasks: [{ ...LOGIN }], sessions: [] })();
    expect(cancelIdleCallback).toHaveBeenCalledWith(1);
  });
});

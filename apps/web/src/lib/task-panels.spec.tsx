import type { TaskPanel } from "@repo/sdk/task-panel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as PanelSearchModule from "~/lib/panel-search";
import type * as TaskPanels from "~/lib/task-panels";
import type * as TaskPanelsStorage from "~/lib/task-panels-storage";

const ONE = "0190a4c0-0000-7000-8000-000000000001";
const TWO = "0190a4c0-0000-7000-8000-000000000002";
const PLAN = ".verdikt/tasks/fix-the-login/plan.md";
const NOTES = ".verdikt/tasks/fix-the-login/notes.md";
const NOW = new Date("2026-12-05T10:00:00.000Z").getTime();

let memory: typeof TaskPanels;
let storage: typeof TaskPanelsStorage;

function copyOf(taskId: string, savedAt: number): TaskPanel {
  return {
    taskId,
    tabs: [
      {
        path: PLAN,
        view: null,
        at: null,
        lines: null,
        scroll: null,
        thread: null,
      },
    ],
    active: PLAN,
    full: false,
    dw: null,
    search: null,
    viewPosition: null,
    lastSessionId: null,
    savedAt,
  };
}

function leftAt(path: string, place: PanelSearchModule.TabPlace): void {
  memory.enterTask(ONE);
  memory.rememberPanel(ONE, { tabs: [path], doc: path, ...place });
}

async function load(): Promise<void> {
  vi.resetModules();
  storage = await import("~/lib/task-panels-storage");
  memory = await import("~/lib/task-panels");
}

beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers({ now: NOW });
  await load();
});

afterEach(() => {
  storage.flushTaskPanels();
  vi.useRealTimers();
});

describe("the memory of a task's panel", () => {
  it("remembers the tabs in their order, the tab in front with its view and lines, and the width", () => {
    leftAt(PLAN, { at: "rollout" });

    memory.rememberPanel(ONE, {
      tabs: [PLAN, NOTES],
      doc: NOTES,
      dv: "source",
      lines: "3-9",
      dw: 700,
    });

    expect(memory.memoryOf(ONE)).toEqual({
      taskId: ONE,
      tabs: [
        {
          path: PLAN,
          view: null,
          at: "rollout",
          lines: null,
          scroll: null,
          thread: null,
        },
        {
          path: NOTES,
          view: "source",
          at: null,
          lines: "3-9",
          scroll: null,
          thread: null,
        },
      ],
      active: NOTES,
      full: false,
      dw: 700,
      search: null,
      viewPosition: null,
      lastSessionId: null,
      savedAt: NOW + 1,
    });
    expect(memory.memoryOf(TWO)).toBeNull();
  });

  it("gives back the keys of the panel it remembers", () => {
    memory.rememberPanel(ONE, {
      tabs: [PLAN, NOTES],
      doc: NOTES,
      dv: "source",
      lines: "3-9",
      dw: 700,
    });

    expect(memory.panelOf(memory.memoryOf(ONE) ?? copyOf(ONE, 1))).toEqual({
      tabs: [PLAN, NOTES],
      doc: NOTES,
      dv: "source",
      lines: "3-9",
      dw: 700,
    });
  });

  it("remembers that the last tab was closed, without the width it had", () => {
    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN, dw: 700 });

    memory.rememberPanel(ONE, { dw: 700 });

    expect(memory.memoryOf(ONE)).toMatchObject({
      tabs: [],
      active: null,
      dw: null,
    });
    expect(memory.panelOf(memory.memoryOf(ONE) ?? copyOf(ONE, 1))).toEqual({});
  });

  it("remembers nothing of a task that never had a tab", () => {
    memory.rememberPanel(ONE, { dw: 700 });

    expect(memory.memoryOf(ONE)).toBeNull();
  });

  it("keeps the time a panel was saved while nothing in it changes, and moves it forward on each change", () => {
    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });
    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });
    expect(memory.memoryOf(ONE)?.savedAt).toBe(NOW);

    memory.rememberPanel(ONE, { tabs: [PLAN, NOTES], doc: NOTES });

    expect(memory.memoryOf(ONE)?.savedAt).toBe(NOW + 1);
  });

  it("writes the panels to the device's storage and reads them back on the next start", async () => {
    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });
    storage.flushTaskPanels();

    await load();

    expect(memory.memoryOf(ONE)).toEqual(copyOf(ONE, NOW));
  });

  it("starts with no panel when the storage cannot be read", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
    });

    await load();

    expect(memory.memoryOf(ONE)).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("withTab", () => {
  it("adds a tab once and shows it, at the top when it was never read", () => {
    const search = {
      view: "list",
      tabs: ["plan.md"],
      doc: "plan.md",
      at: "rollout",
      dv: "source" as const,
      dw: 700,
    };

    expect(
      memory.withTab(search, { path: "src/a.ts", lines: "12-30" }),
    ).toEqual({
      view: "list",
      tabs: ["plan.md", "src/a.ts"],
      doc: "src/a.ts",
      at: undefined,
      dv: undefined,
      lines: "12-30",
      dw: 700,
    });
    expect(memory.withTab(search, { path: "plan.md" })).toMatchObject({
      tabs: ["plan.md"],
      doc: "plan.md",
      lines: undefined,
    });
  });

  it("shows a tab again where it was left, its view and its lines", () => {
    leftAt("plan.md", { at: "rollout", dv: "source", lines: "4-8" });

    expect(
      memory.withTab(
        { tabs: ["plan.md", "notes.md"], doc: "notes.md", at: "top", dw: 700 },
        { path: "plan.md" },
      ),
    ).toEqual({
      tabs: ["plan.md", "notes.md"],
      doc: "plan.md",
      at: "rollout",
      dv: "source",
      lines: "4-8",
      dw: 700,
    });
  });

  it("puts a link's lines on a tab already read, from its top, in its view", () => {
    leftAt("plan.md", { at: "rollout", dv: "source", lines: "4-8" });

    expect(
      memory.withTab(
        { tabs: ["plan.md"] },
        { path: "plan.md", lines: "12-30" },
      ),
    ).toEqual({
      tabs: ["plan.md"],
      doc: "plan.md",
      at: undefined,
      dv: "source",
      lines: "12-30",
    });
  });

  it("opens the first tab of a search without any", () => {
    expect(memory.withTab({}, { path: "plan.md" })).toMatchObject({
      tabs: ["plan.md"],
      doc: "plan.md",
    });
  });
});

describe("the changes of a variant step", () => {
  const TRY = ".verdikt/runs/ship-1/try";
  const PICK = ".verdikt/runs/ship-1/again";

  it("keep a single tab, in its place, whichever variant is asked", () => {
    const shown = memory.withTab(
      { tabs: ["a.md", `${TRY}/careful/`, "b.md"], doc: "a.md" },
      { path: `${TRY}/terse/` },
    );

    expect(shown.tabs).toEqual(["a.md", `${TRY}/terse/`, "b.md"]);
    expect(shown.doc).toBe(`${TRY}/terse/`);
  });

  it("do not take the tab of another step, nor of a document", () => {
    const tabs = [`${PICK}/careful/`, `${TRY}/careful/plan.md`];

    expect(
      memory.withTab({ tabs, doc: tabs[0] }, { path: `${TRY}/careful/` }).tabs,
    ).toEqual([...tabs, `${TRY}/careful/`]);
    expect(
      memory.withTab(
        { tabs: [`${TRY}/careful/`], doc: `${TRY}/careful/` },
        { path: `${TRY}/careful/plan.md` },
      ).tabs,
    ).toEqual([`${TRY}/careful/`, `${TRY}/careful/plan.md`]);
  });
});

describe("the places of the tabs", () => {
  it("recalls nothing for a tab never read", () => {
    expect(memory.recalledTab({ taskId: ONE, path: PLAN })).toEqual({});
  });

  it("recalls the place each tab of a task was left at, its view and its lines", () => {
    leftAt(PLAN, { at: "rollout", dv: "source", lines: "12" });

    expect(memory.recalledTab({ taskId: ONE, path: PLAN })).toEqual({
      at: "rollout",
      dv: "source",
      lines: "12",
    });
    expect(memory.recalledTab({ taskId: TWO, path: PLAN })).toEqual({});
  });
});

describe("the reading of each tab", () => {
  it("keeps the scroll of a page with the fingerprint it was read at", () => {
    leftAt(PLAN, {});
    const key = memory.readerKeyOf({ taskId: ONE, path: PLAN });

    memory.rememberReadingScroll(key, { x: 0, y: 420, fingerprint: "v1" });

    expect(memory.keptReadingScroll(key)).toEqual({
      x: 0,
      y: 420,
      fingerprint: "v1",
    });
    expect(memory.memoryOf(ONE)?.tabs[0]?.scroll).toEqual({
      x: 0,
      y: 420,
      fingerprint: "v1",
    });
  });

  it("keeps the comment thread open on a tab, until it is closed", () => {
    leftAt(PLAN, {});
    const key = memory.readerKeyOf({ taskId: ONE, path: PLAN });

    memory.rememberThread(key, "thread-1");
    expect(memory.keptThread(key)).toBe("thread-1");

    memory.rememberThread(key, null);
    expect(memory.keptThread(key)).toBeNull();
  });

  it("keeps nothing for a tab the task does not hold", () => {
    leftAt(PLAN, {});
    const key = memory.readerKeyOf({ taskId: ONE, path: NOTES });

    memory.rememberThread(key, "thread-1");
    memory.rememberReadingScroll(key, { x: 0, y: 1, fingerprint: "v1" });

    expect(memory.keptThread(key)).toBeNull();
    expect(memory.keptReadingScroll(key)).toBeNull();
    expect(memory.memoryOf(ONE)?.tabs.map((tab) => tab.path)).toEqual([PLAN]);
  });

  it("keeps the reading of a hidden tab when another tab comes in front", () => {
    leftAt(PLAN, { at: "rollout" });
    const key = memory.readerKeyOf({ taskId: ONE, path: PLAN });
    memory.rememberThread(key, "thread-1");

    memory.rememberPanel(ONE, { tabs: [PLAN, NOTES], doc: NOTES });

    expect(memory.recalledTab({ taskId: ONE, path: PLAN })).toEqual({
      at: "rollout",
    });
    expect(memory.keptThread(key)).toBe("thread-1");
  });
});

describe("the file search of a task's panel", () => {
  it("keeps what was typed, even on a task with no tab, and forgets it once emptied", () => {
    memory.rememberFileSearch(TWO, "login");
    expect(memory.keptFileSearch(TWO)).toBe("login");

    memory.rememberFileSearch(TWO, "");
    expect(memory.keptFileSearch(TWO)).toBe("");
    expect(memory.memoryOf(TWO)?.search).toBeNull();
  });

  it("is kept when the tabs of the task change", () => {
    memory.rememberFileSearch(ONE, "plan");

    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });

    expect(memory.keptFileSearch(ONE)).toBe("plan");
  });
});

describe("the view position", () => {
  it("is kept for each task on its own", () => {
    memory.rememberViewPosition(ONE, 640);
    memory.rememberViewPosition(TWO, 120);

    expect(memory.keptViewPosition(ONE)).toBe(640);
    expect(memory.keptViewPosition(TWO)).toBe(120);
  });

  it("is the top for a task never scrolled, and keeps no panel for it", () => {
    memory.rememberViewPosition(ONE, 0);

    expect(memory.keptViewPosition(ONE)).toBeNull();
    expect(memory.memoryOf(ONE)).toBeNull();
  });

  it("goes back to the top once the view is scrolled back up", () => {
    memory.rememberViewPosition(ONE, 640);

    memory.rememberViewPosition(ONE, 0);

    expect(memory.keptViewPosition(ONE)).toBeNull();
    expect(memory.memoryOf(ONE)?.viewPosition).toBeNull();
  });

  it("is kept when the tabs of the task change", () => {
    memory.rememberViewPosition(ONE, 640);

    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });

    expect(memory.keptViewPosition(ONE)).toBe(640);
  });

  it("comes back on the next start", async () => {
    memory.rememberViewPosition(ONE, 640);
    storage.flushTaskPanels();

    await load();

    expect(memory.keptViewPosition(ONE)).toBe(640);
  });
});

describe("the full page", () => {
  it("is remembered with the tabs and given back with their keys", () => {
    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN, full: true });

    const kept = memory.memoryOf(ONE);

    expect(kept === null ? null : memory.panelOf(kept)).toEqual({
      tabs: [PLAN],
      doc: PLAN,
      full: true,
    });
  });
});

describe("the copies the host holds", () => {
  it("replace an older panel of the page, and an older copy of the host does not replace the page's", () => {
    memory.rememberPanel(ONE, { tabs: [PLAN, NOTES], doc: NOTES });
    memory.rememberPanel(TWO, { tabs: [NOTES], doc: NOTES });

    memory.mergeTaskPanels([copyOf(ONE, NOW + 5), copyOf(TWO, NOW - 5)]);

    expect(memory.memoryOf(ONE)).toEqual(copyOf(ONE, NOW + 5));
    expect(memory.memoryOf(TWO)?.active).toBe(NOTES);
    expect(memory.unsentTaskPanels().map((copy) => copy.taskId)).toEqual([TWO]);
  });

  it("are no longer sent once the host holds them", () => {
    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });
    const [unsent] = memory.unsentTaskPanels();

    memory.markTaskPanelSent(unsent ?? copyOf(ONE, 0));

    expect(memory.unsentTaskPanels()).toEqual([]);
  });

  it("forget a panel the host held and no longer holds, as for an archived task, and keep one never sent", () => {
    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });
    memory.markTaskPanelSent(memory.memoryOf(ONE) ?? copyOf(ONE, 0));
    memory.rememberPanel(TWO, { tabs: [PLAN], doc: PLAN });

    memory.mergeTaskPanels([]);

    expect(memory.memoryOf(ONE)).toBeNull();
    expect(memory.memoryOf(TWO)).not.toBeNull();
  });

  it("are merged once, so that a list read again does not drop a panel kept since", () => {
    memory.mergeTaskPanels([copyOf(ONE, NOW - 5)]);
    expect(memory.hostPanelsMerged()).toBe(true);
    memory.rememberPanel(TWO, { tabs: [PLAN], doc: PLAN });
    memory.markTaskPanelSent(memory.memoryOf(TWO) ?? copyOf(TWO, 0));

    memory.mergeTaskPanels([copyOf(ONE, NOW - 5)]);

    expect(memory.memoryOf(TWO)).not.toBeNull();
  });
});

describe("the task on screen when the host's copies come", () => {
  it("keeps its panel once the user touched it since the start", () => {
    memory.enterTask(ONE);
    memory.rememberPanel(ONE, { tabs: [PLAN, NOTES], doc: NOTES });

    memory.mergeTaskPanels([copyOf(ONE, NOW + 5)]);

    expect(memory.memoryOf(ONE)?.active).toBe(NOTES);
  });

  it("sends the panel it keeps to the host, newer than the host's copy", () => {
    memory.enterTask(ONE);
    memory.rememberPanel(ONE, { tabs: [PLAN, NOTES], doc: NOTES });

    memory.mergeTaskPanels([copyOf(ONE, NOW + 5)]);

    const [unsent] = memory.unsentTaskPanels();
    expect(unsent?.active).toBe(NOTES);
    expect(unsent?.savedAt).toBeGreaterThan(NOW + 5);
  });

  it("takes the host's newer copy while the user has not touched it", async () => {
    memory.rememberPanel(ONE, { tabs: [PLAN, NOTES], doc: NOTES });
    storage.flushTaskPanels();
    await load();
    memory.enterTask(ONE);

    memory.mergeTaskPanels([copyOf(ONE, NOW + 5)]);

    expect(memory.memoryOf(ONE)).toEqual(copyOf(ONE, NOW + 5));
  });
});

describe("the device's copy", () => {
  it("is written at once when the user leaves a task", async () => {
    memory.enterTask(ONE);
    memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });

    memory.enterTask(TWO);
    await load();

    expect(memory.memoryOf(ONE)).toEqual(copyOf(ONE, NOW));
  });
});

describe("a link waiting for its task", () => {
  it("is taken once, by its own task only", () => {
    memory.awaitArrival({ taskId: ONE, path: PLAN });

    expect(memory.takeArrival(TWO)).toBeNull();
    memory.awaitArrival({ taskId: ONE, path: PLAN });
    expect(memory.takeArrival(ONE)).toBe(PLAN);
    expect(memory.takeArrival(ONE)).toBeNull();
  });
});

it("keeps one tab for a document, whichever of its versions is asked", () => {
  const filed = ".verdikt/tasks/fix/variants/careful/plan.md";
  const written = ".verdikt/runs/r1/try/terse/plan.md";

  const shown = memory.withTab(
    { tabs: ["plan.md", written, "b.md"], doc: "b.md" },
    { path: filed },
  );

  expect(shown.tabs).toEqual(["plan.md", filed, "b.md"]);
  expect(shown.doc).toBe(filed);
});

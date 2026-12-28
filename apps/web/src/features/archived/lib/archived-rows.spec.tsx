import type { ArchivedAutomation, ArchivedList } from "@repo/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { archivedAutomation } from "~/__tests__/automations";
import type { LabelsByTask } from "~/api/label.queries";
import {
  archivedCount,
  archivedRowHeight,
  archivedRows,
  flowToName,
  prepareWhenIdle,
} from "~/features/archived/lib/archived-rows";
import { ALL_FOLDED, type ArchivedFolds, withFold } from "~/lib/archived-folds";
import type { ArchivedFilter } from "~/lib/archived-search";

const NO_AUTOMATION = {
  automations: { search: "", automations: [] },
  folds: ALL_FOLDED,
};

const RATE_CARD = {
  id: "0190a4c0-0000-7000-8000-000000000001",
  title: "Rate card export",
  repoName: "platform",
  flowName: null,
  sessionCount: 2,
  documentCount: 4,
  onCheckout: false,
  archivedAt: "2026-11-12T12:00:00.000Z",
};

const LOGIN = {
  id: "0190a4c0-0000-7000-8000-000000000002",
  title: "Fix login redirect loop",
  repoName: "widget",
  flowName: null,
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
  flowConversations: [],
  toolConversations: [],
};

describe("archivedRows", () => {
  it("lists every task then every session, each under a label with its count", () => {
    expect(
      archivedRows(ARCHIVED, { query: "", show: "all", ...NO_AUTOMATION }),
    ).toEqual([
      { kind: "label", section: "tasks", count: 2, first: true },
      { kind: "task", task: RATE_CARD, nameMarks: [], contextMarks: [] },
      { kind: "task", task: LOGIN, nameMarks: [], contextMarks: [] },
      { kind: "label", section: "sessions", count: 2, first: false },
      { kind: "session", session: BENCHMARK, nameMarks: [], contextMarks: [] },
      { kind: "session", session: TOGGLE, nameMarks: [], contextMarks: [] },
    ]);
  });

  it("keeps the matching rows, counts them, and finds a session by its task", () => {
    expect(
      archivedRows(ARCHIVED, { query: "rate", show: "all", ...NO_AUTOMATION }),
    ).toEqual([
      { kind: "label", section: "tasks", count: 1, first: true },
      { kind: "task", task: RATE_CARD, nameMarks: [[0, 4]], contextMarks: [] },
      { kind: "label", section: "sessions", count: 1, first: false },
      {
        kind: "session",
        session: BENCHMARK,
        nameMarks: [],
        contextMarks: [[0, 4]],
      },
    ]);
  });

  it("marks the name of a session apart from its task", () => {
    expect(
      archivedRows(ARCHIVED, {
        query: "toggle",
        show: "all",
        ...NO_AUTOMATION,
      }),
    ).toEqual([
      { kind: "label", section: "sessions", count: 1, first: true },
      {
        kind: "session",
        session: TOGGLE,
        nameMarks: [[15, 21]],
        contextMarks: [],
      },
    ]);
  });

  it("leaves out a section with no row, and has no row when nothing matches", () => {
    expect(
      archivedRows(ARCHIVED, { query: "login", show: "all", ...NO_AUTOMATION }),
    ).toEqual([
      { kind: "label", section: "tasks", count: 1, first: true },
      { kind: "task", task: LOGIN, nameMarks: [[4, 9]], contextMarks: [] },
    ]);
    expect(
      archivedRows(ARCHIVED, { query: "zzgl", show: "all", ...NO_AUTOMATION }),
    ).toEqual([]);
    expect(
      archivedRows(
        {
          tasks: [],
          sessions: [],
          flowConversations: [],
          toolConversations: [],
        },
        { query: "", show: "all", ...NO_AUTOMATION },
      ),
    ).toEqual([]);
  });
});

describe("the labels of archived tasks", () => {
  const LABELS = new Map([
    [
      LOGIN.id,
      [
        { key: "client", value: "orbit", origin: "hand", by: null },
        { key: "urgent", value: null, origin: "hand", by: null },
      ] as const,
    ],
  ]) as unknown as LabelsByTask;

  it("find a task, and mark nothing in its name", () => {
    expect(
      archivedRows(ARCHIVED, {
        query: "orbit",
        show: "all",
        labels: LABELS,
        ...NO_AUTOMATION,
      }),
    ).toEqual([
      { kind: "label", section: "tasks", count: 1, first: true },
      {
        kind: "task",
        task: LOGIN,
        labels: LABELS.get(LOGIN.id),
        nameMarks: [],
        contextMarks: [],
      },
    ]);
  });
});

const RUN = { ...LOGIN, id: "run", title: "Compare answers", flowName: "ab" };

const CONVERSATION = {
  id: "0190a4c0-0000-7000-8000-000000000031",
  flowId: "project:/code/platform:ship",
  flowName: "ship",
  request: "Add a judge step",
  place: "platform",
  archivedAt: "2026-11-15T12:00:00.000Z",
};

const MIXED: ArchivedList = {
  tasks: [RATE_CARD, RUN],
  toolConversations: [],
  flowConversations: [CONVERSATION],
  sessions: [BENCHMARK],
};

function sectionsOf(show: ArchivedFilter, query = ""): string[] {
  return archivedRows(MIXED, { query, show, ...NO_AUTOMATION }).flatMap((row) =>
    row.kind === "label" ? [row.section] : [],
  );
}

describe("the sections of the archive", () => {
  it("sets the flow runs and the flow conversations apart", () => {
    expect(sectionsOf("all")).toEqual([
      "tasks",
      "runs",
      "conversations",
      "sessions",
    ]);
  });

  it("keeps the section the filter names", () => {
    expect(sectionsOf("runs")).toEqual(["runs"]);
    expect(sectionsOf("conversations")).toEqual(["conversations"]);
    expect(sectionsOf("sessions", "nothing like it")).toEqual([]);
  });

  it("finds a run and a conversation by their flow", () => {
    expect(sectionsOf("all", "ab")).toEqual(["runs"]);
    expect(sectionsOf("all", "ship")).toEqual(["conversations"]);
    expect(sectionsOf("all", "judge")).toEqual(["conversations"]);
  });

  it("sets the conversations on tools among those on flows, the latest first, and finds one by its tool", () => {
    const onTool = {
      id: "0190a4c0-0000-7000-8000-000000000032",
      repoId: null,
      toolName: "clients/add",
      request: "Add a limit",
      place: "Personal",
      archivedAt: "2026-11-16T12:00:00.000Z",
    };
    const archived = { ...MIXED, toolConversations: [onTool] };
    const found = (query: string) =>
      archivedRows(archived, {
        query,
        show: "conversations",
        ...NO_AUTOMATION,
      }).flatMap((row) =>
        row.kind === "conversation" ? [row.conversation] : [],
      );

    expect(found("")).toEqual([onTool, CONVERSATION]);
    expect(found("clients")).toEqual([onTool]);
  });

  it("names the flow of a run only when its title does not", () => {
    expect(flowToName({ title: "Compare answers", flowName: "ab" })).toBe(
      "/ab",
    );
    expect(flowToName({ title: "/ab the diff", flowName: "ab" })).toBeNull();
    expect(flowToName({ title: "/abc", flowName: "ab" })).toBe("/ab");
    expect(flowToName({ title: "Fix it", flowName: null })).toBeNull();
  });
});

const REPORT = archivedAutomation();

const TRIAGE = archivedAutomation({
  automationId: "00000000-0000-4000-8000-000000000002",
  name: "Linear triage",
  flowName: "triage",
  runs: 2,
});

const TRIAGE_OPEN = withFold(ALL_FOLDED, {
  automationId: TRIAGE.automationId,
  folded: false,
  shown: { automations: [REPORT, TRIAGE], search: "", alone: false },
});

const REPORT_CLOSED = withFold(ALL_FOLDED, {
  automationId: REPORT.automationId,
  folded: true,
  shown: { automations: [REPORT, TRIAGE], search: "", alone: false },
});

function linesOf({
  automations = [REPORT, TRIAGE],
  search = "",
  show = "all",
  folds = ALL_FOLDED,
}: {
  automations?: ArchivedAutomation[];
  search?: string;
  show?: ArchivedFilter;
  folds?: ArchivedFolds;
} = {}): string[] {
  return archivedRows(MIXED, {
    query: search,
    show,
    automations: { search, automations },
    folds,
  }).flatMap((row) => {
    switch (row.kind) {
      case "label":
        return [`${row.section} ${String(row.count)}`];
      case "automation":
        return [`${row.open ? "v" : ">"} ${row.automation.name}`];
      case "run":
        return [`run ${String(row.index)}${row.search && ` of ${row.search}`}`];
      case "task":
      case "conversation":
      case "session":
        return [];
    }
  });
}

describe("the automations of the archive", () => {
  it("lists one folded row per automation after the tasks, counting the automations", () => {
    expect(linesOf()).toEqual([
      "tasks 1",
      "automations 2",
      "> Client report",
      "> Linear triage",
      "runs 1",
      "conversations 1",
      "sessions 1",
    ]);
  });

  it("holds a place for every run of an unfolded automation", () => {
    expect(linesOf({ folds: TRIAGE_OPEN }).slice(1, 6)).toEqual([
      "automations 2",
      "> Client report",
      "v Linear triage",
      "run 0",
      "run 1",
    ]);
  });

  it("unfolds the first automation when the filter keeps only them, unless it was folded", () => {
    expect(linesOf({ show: "automations" })).toEqual([
      "automations 2",
      "v Client report",
      "run 0",
      "run 1",
      "run 2",
      "> Linear triage",
    ]);
    expect(
      linesOf({
        show: "automations",
        folds: REPORT_CLOSED,
      }),
    ).toEqual(["automations 2", "> Client report", "> Linear triage"]);
  });

  it("unfolds only the runs a date finds, and leaves out an automation with none", () => {
    expect(
      linesOf({
        automations: [{ ...REPORT, runsFound: 1 }, TRIAGE],
        search: "2026-12-24",
      }),
    ).toEqual(["automations 1", "v Client report", "run 0 of 2026-12-24"]);
  });

  it("finds an automation by its name, and unfolds all of its runs on demand", () => {
    expect(linesOf({ search: "triage" })).toEqual([
      "automations 1",
      "> Linear triage",
    ]);
    expect(
      linesOf({
        search: "triage",
        folds: TRIAGE_OPEN,
      }),
    ).toEqual(["automations 1", "v Linear triage", "run 0", "run 1"]);
  });

  it("counts every archived run in the total", () => {
    expect(
      archivedCount(MIXED, { search: "", automations: [REPORT, TRIAGE] }),
    ).toBe(9);
  });
});

describe("archivedRowHeight", () => {
  it("leaves a label a gap above it, unless it comes first", () => {
    const label = { kind: "label", section: "sessions", count: 1 } as const;

    expect(
      archivedRowHeight({ ...label, first: false }) -
        archivedRowHeight({ ...label, first: true }),
    ).toBe(12);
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
      flowConversations: [],
      toolConversations: [],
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
    prepareWhenIdle({
      tasks: [{ ...LOGIN }],
      sessions: [],
      flowConversations: [],
      toolConversations: [],
    })();
    expect(cancelIdleCallback).toHaveBeenCalledWith(1);
  });
});

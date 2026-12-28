import type { ArchivedList, Session, Task } from "@repo/sdk";
import { Folder, SquareTerminal } from "lucide-react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  archivedSource,
  type MenuContext,
  type MenuEffects,
  type MenuItem,
  sessionsSource,
  shortcutEnd,
  tasksSource,
} from "~/features/command-menu/lib/sources";
import { search } from "~/lib/match";
import type { RowContext } from "~/lib/row-actions";
import { rememberLastSession } from "~/lib/task-panels";

const host = vi.hoisted(() => ({
  openSessionAgain: vi.fn<(sessionId: string) => void>(),
  askWake: vi.fn<(sessionId: string) => void>(),
}));

vi.mock("~/hooks/use-session-statuses", () => ({
  openSessionAgain: host.openSessionAgain,
}));

vi.mock("~/lib/session-wake", () => ({ askWake: host.askWake }));

beforeEach(() => {
  host.openSessionAgain.mockReset();
  host.askWake.mockReset();
});

const ROW_CONTEXT: RowContext = {
  agentLaunchBlocks: { any: null, of: () => null },
  shownSessionId: null,
  statusOf: (aimed) => aimed.status,
  unreadCommentsOf: () => 0,
  surface: "command-menu",
  openIn: null,
};

function session([id, title]: [string, string], lastActiveAt: string): Session {
  return {
    id,
    title,
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt,
    conversationMissing: false,
    agent: "claude",
  };
}

function task([id, title]: [string, string], sessions: Session[] = []): Task {
  return {
    id,
    title,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions,
    repoName: "platform",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/repos/platform",
      failure: null,
    },
    state: "on",
  };
}

const RATE = task(
  ["t1", "Rate limiting on the public API"],
  [
    session(["s1", "Implement the middleware"], "2026-11-01T09:00:00.000Z"),
    session(["s2", "Rate limit options"], "2026-11-03T09:00:00.000Z"),
  ],
);

const TASKS: readonly Task[] = [
  RATE,
  task(["t2", "Audit log export to CSV"]),
  task(
    ["t3", "Rate the release notes"],
    [session(["s3", "Draft"], "2026-11-02T09:00:00.000Z")],
  ),
  task(["t4", "Audit the billing"]),
  task(
    ["t5", "Audit trail"],
    [session(["s5", "Rate audit"], "2026-11-01T09:00:00.000Z")],
  ),
];

function listed(tasks: readonly Task[]): MenuContext {
  return {
    tasks,
    archived: null,
    onScreen: null,
    recent: [],
    rowContext: ROW_CONTEXT,
    labels: false,
    shownDocument: null,
    spaces: { organisations: [], current: null },
    flow: null,
    keymap: null,
    flows: [],
    tools: null,
  };
}

function taskTitles(query: string): string[] {
  return search(tasksSource(listed(TASKS)), query).hits.map(
    ({ row }) => row.task.title,
  );
}

function sessionHits(query: string) {
  return search(sessionsSource(listed(TASKS)), query).hits.map(
    ({ row, nameMarks, contextMarks }) => [
      row.session.title,
      nameMarks,
      contextMarks,
    ],
  );
}

it("builds the rows of a list once, and again for a new list", () => {
  const { rows } = tasksSource(listed(TASKS));

  expect(tasksSource(listed(TASKS)).rows).toBe(rows);
  expect(sessionsSource(listed(TASKS)).rows).toBe(
    sessionsSource(listed(TASKS)).rows,
  );
  expect(tasksSource(listed([...TASKS, task(["t6", "Sixth"])])).rows).not.toBe(
    rows,
  );
});

it("indexes again only the task a refetch changed, and its sessions", () => {
  const before = structuredClone(TASKS);
  search(tasksSource(listed(before)), "rate");
  search(sessionsSource(listed(before)), "rate");
  const renamed = { ...RATE, title: "Rate limits of the API" };
  const after = before.with(0, structuredClone(renamed));
  const work = () => [
    search(tasksSource(listed(after)), "rate").work,
    search(sessionsSource(listed(after)), "rate").work,
  ];

  const [tasksFirst = 0, sessionsFirst = 0] = work();
  const [tasksAgain = 0, sessionsAgain = 0] = work();

  expect(tasksFirst - tasksAgain).toBe("rate limits of the api".length);
  expect(sessionsFirst - sessionsAgain).toBe(
    "implement the middleware".length +
      "rate limit options".length +
      2 * "rate limits of the api".length,
  );
});

it("dates a task by its most recent session, and a task without one as the oldest", () => {
  const tasks = tasksSource(listed(TASKS));

  expect(tasks.rows.map((row) => tasks.activity(row))).toEqual([
    Date.parse("2026-11-03T09:00:00.000Z"),
    0,
    Date.parse("2026-11-02T09:00:00.000Z"),
    0,
    Date.parse("2026-11-01T09:00:00.000Z"),
  ]);
});

it("finds a session by words spread over its name and the name of its task", () => {
  expect(sessionHits("rate middleware")).toEqual([
    ["Implement the middleware", [[14, 24]], [[0, 4]]],
  ]);
});

it("finds a session by the name of its task alone", () => {
  const inTask = [
    [21, 27],
    [28, 31],
  ];

  expect(taskTitles("public api")).toEqual(["Rate limiting on the public API"]);
  expect(sessionHits("public api")).toEqual([
    ["Rate limit options", [], inTask],
    ["Implement the middleware", [], inTask],
  ]);
});

it("puts each word at its best place, exact in the task before a typo in the session", () => {
  expect(taskTitles("limiti")).toEqual(["Rate limiting on the public API"]);
  expect(sessionHits("limiti")).toEqual([
    ["Rate limit options", [], [[5, 11]]],
    ["Implement the middleware", [], [[5, 11]]],
  ]);
});

it("ranks a tie by the most recent activity, then by the order of the list", () => {
  expect(taskTitles("rate")).toEqual([
    "Rate limiting on the public API",
    "Rate the release notes",
  ]);
  expect(taskTitles("audit")).toEqual([
    "Audit trail",
    "Audit log export to CSV",
    "Audit the billing",
  ]);
  expect(sessionHits("rate").map(([title]) => title)).toEqual([
    "Rate limit options",
    "Rate audit",
    "Draft",
    "Implement the middleware",
  ]);
});

const ARCHIVED: ArchivedList = {
  tasks: [
    {
      id: "a1",
      title: "Rate card export",
      repoName: "platform",
      flowName: null,
      sessionCount: 2,
      documentCount: null,
      onCheckout: false,
      archivedAt: "2026-11-12T12:00:00.000Z",
    },
  ],
  sessions: [
    {
      id: "a2",
      title: "Benchmark against staging",
      taskId: "t1",
      taskTitle: "Rate limiting on the public API",
      repoName: "platform",
      archivedAt: "2026-11-14T12:00:00.000Z",
    },
  ],
  flowConversations: [],
  toolConversations: [],
};

function archivedFound(query: string): MenuItem[] {
  const source = archivedSource({ ...listed(TASKS), archived: ARCHIVED });
  return search(source, query).hits.map((hit) => source.present(hit));
}

function searchOf(item: MenuItem): unknown {
  const searches: unknown[] = [];
  const go: MenuEffects["go"] = (options) => {
    searches.push([options.to, "search" in options ? options.search : null]);
    return Promise.resolve("navigated");
  };
  void item.run({
    go,
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  });
  return searches[0];
}

it("shows an archived task or session greyed out but chosen like any row, its task as context, noted Archived", () => {
  const [archivedTask, archivedSession] = archivedFound("rate");

  expect(archivedSession).toMatchObject({
    id: "archived:session:a2",
    icon: SquareTerminal,
    name: { text: "Benchmark against staging", marks: [] },
    context: { text: "Rate limiting on the public API", marks: [[0, 4]] },
    end: { kind: "note", text: "Archived" },
    disabled: false,
    faded: true,
  });
  expect(archivedTask).toMatchObject({
    id: "archived:task:a1",
    icon: Folder,
    name: { text: "Rate card export", marks: [[0, 4]] },
    context: null,
    end: { kind: "note", text: "Archived" },
    disabled: false,
    faded: true,
  });
});

it("opens the Archived page searched on the name of the archived row chosen", () => {
  const [archivedTask] = archivedFound("card");
  const [archivedSession] = archivedFound("benchmark");

  expect(archivedTask === undefined ? null : searchOf(archivedTask)).toEqual([
    "/archived",
    { aq: "Rate card export" },
  ]);
  expect(
    archivedSession === undefined ? null : searchOf(archivedSession),
  ).toEqual(["/archived", { aq: "Benchmark against staging" }]);
});

it("opens a task chosen on the session it was last on, or on its view", async () => {
  const gone: unknown[] = [];
  const go: MenuEffects["go"] = (options) => {
    gone.push([options.to, "params" in options ? options.params : null]);
    return Promise.resolve("navigated");
  };
  const source = tasksSource(listed(TASKS));
  const [rate] = search(source, "public").hits;
  const [audit] = search(source, "audit log").hits;
  rememberLastSession("t1", "s2");

  if (rate === undefined || audit === undefined) throw new Error("no hit");
  const effects: MenuEffects = {
    go,
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  };
  await source.present(rate).run(effects);
  await source.present(audit).run(effects);

  expect(gone).toEqual([
    ["/tasks/$taskId/sessions/$sessionId", { taskId: "t1", sessionId: "s2" }],
    ["/tasks/$taskId", { taskId: "t2" }],
  ]);
});

it("opens the session chosen, and opens it again when it is the one on screen", async () => {
  const source = sessionsSource(listed(TASKS));
  const [hit] = search(source, "middleware").hits;
  const gone: unknown[] = [];
  const go: MenuEffects["go"] = (options) => {
    gone.push(options.to);
    return Promise.resolve("navigated");
  };

  expect(hit).toBeDefined();
  if (hit === undefined) return;
  await source.present(hit).run({
    go,
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  });

  expect(gone).toEqual(["/tasks/$taskId/sessions/$sessionId"]);
  expect(host.openSessionAgain).toHaveBeenCalledExactlyOnceWith("s1");
  expect(host.askWake).toHaveBeenCalledExactlyOnceWith("s1");
});

it("finds no archived row before the archives are loaded", () => {
  expect(search(archivedSource(listed(TASKS)), "rate").hits).toEqual([]);
});

it("shows a row the chord that runs it, but not a key that only acts where the focus is", () => {
  expect(shortcutEnd("open-in-editor")).toEqual({
    kind: "shortcut",
    shortcut: "open-in-editor",
  });
  expect(shortcutEnd("mark-unread")).toBeNull();
  expect(shortcutEnd(null)).toBeNull();
});

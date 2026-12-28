import type { ArchivedList, FlowSummary, Session, Task } from "@repo/sdk";
import { Copy, Link2 } from "lucide-react";
import { afterEach, expect, it, vi } from "vitest";

import { toolGroups, toolRepoId, toolSummary } from "~/__tests__/tools";
import {
  menuGroups,
  prepareWhenIdle,
} from "~/features/command-menu/lib/commands";
import {
  archivedSource,
  type MenuContext,
  type MenuEffects,
  type MenuItem,
  sessionsSource,
  tasksSource,
} from "~/features/command-menu/lib/sources";
import type { CopyChoice } from "~/hooks/use-document-copy";
import { search } from "~/lib/match";
import type { RowContext } from "~/lib/row-actions";
import { takeWake } from "~/lib/session-wake";

type Destination = { to: unknown; params: unknown };

const ROW_CONTEXT: RowContext = {
  agentLaunchBlocks: { any: null, of: () => null },
  shownSessionId: null,
  statusOf: (listed) => listed.status,
  unreadCommentsOf: () => 0,
  surface: "command-menu",
  openIn: null,
};

const ARCHIVED: ArchivedList = {
  tasks: Array.from({ length: 5 }, (_unused, index) => ({
    id: `a${index}`,
    title: `Rate card export ${index}`,
    repoName: "platform",
    flowName: null,
    sessionCount: 0,
    documentCount: null,
    launchAsk: "inputs",
    inputs: [],
    onCheckout: false,
    archivedAt: `2026-11-0${index + 1}T12:00:00.000Z`,
  })),
  sessions: [
    {
      id: "as1",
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

function session(
  [id, title]: [string, string],
  state: Session["state"] = "on",
): Session {
  return {
    id,
    title,
    status: "unread",
    markedUnread: false,
    state,
    lastActiveAt: "2026-11-01T09:00:00.000Z",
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
    repoName: id === "t1" ? "platform" : "billing",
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

const TASKS: readonly Task[] = [
  task(
    ["t1", "Rate limiting on the public API"],
    [
      session(["s1", "Implement the middleware"]),
      session(["s2", "Rate limit options"], "off"),
    ],
  ),
  task(["t2", "Fix the double charge on billing webhooks"]),
  task(["t3", "SSO for the console"], [session(["s3", "Plan the SCIM sync"])]),
];

const TASKS_ONLY: MenuContext = {
  tasks: TASKS,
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

const WITH_ARCHIVED: MenuContext = { ...TASKS_ONLY, archived: ARCHIVED };

afterEach(() => {
  vi.useRealTimers();
});

function destinationOf(item: MenuItem): Destination | undefined {
  const destinations: Destination[] = [];
  const go: MenuEffects["go"] = (options) => {
    destinations.push({
      to: options.to,
      params: "params" in options ? options.params : undefined,
    });
    return Promise.resolve("navigated");
  };
  void item.run({
    go,
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  });
  return destinations[0];
}

function ends(query: string): MenuItem["end"][] {
  return menuGroups(query, TASKS_ONLY).flatMap(({ items }) =>
    items.map(({ end }) => end),
  );
}

function workOn(tasks: readonly Task[]): number {
  const context: MenuContext = { ...TASKS_ONLY, tasks };
  return (
    search(tasksSource(context), "rate").work +
    search(sessionsSource(context), "rate").work
  );
}

function archiveWork(archived: ArchivedList): number {
  return search(archivedSource({ ...TASKS_ONLY, archived }), "rate").work;
}

function namesFound(query: string, context: MenuContext) {
  return menuGroups(query, context).map(({ heading, items }) => [
    heading,
    items.map(({ name }) => name.text),
  ]);
}

function rowsFor(query: string, context = TASKS_ONLY): [string, string[]][] {
  return menuGroups(query, context).map(({ heading, items }) => [
    heading,
    items.map(
      (item) =>
        `${item.name.text}${item.context === null ? "" : ` (${item.context.text})`} → ${String(destinationOf(item)?.to)}`,
    ),
  ]);
}

it("offers Archived, Settings, Flows, Tools, Automations and Insights under Go to and New task under Create while nothing is typed and nothing was visited", () => {
  expect(rowsFor(" ")).toEqual([
    [
      "Go to",
      [
        "Archived → /archived",
        "Settings → /settings",
        "Flows → /flows",
        "Tools → /flows/tools",
        "Automations → /automations",
        "Insights → /insights",
      ],
    ],
    ["Create", ["New task → /new-task"]],
  ]);
});

it("searches the pages once something is typed", () => {
  expect(rowsFor("about")).toEqual([
    ["Settings", ["General → /settings/general"]],
  ]);
});

it("finds the sections by their context, Settings first, and marks only their own name", () => {
  expect(
    menuGroups("sett", TASKS_ONLY).map(({ heading, items }) => [
      heading,
      items.map(({ name }) => [name.text, name.marks]),
    ]),
  ).toEqual([
    [
      "Go to",
      [
        ["Settings", [[0, 4]]],
        ["Not sent", [[4, 8]]],
      ],
    ],
    [
      "Settings",
      [
        ["General", []],
        ["Appearance", []],
        ["Notifications", []],
        ["Shortcuts", []],
      ],
    ],
  ]);
});

it("leaves out a group that found nothing", () => {
  expect(rowsFor("zzgl")).toEqual([]);
});

it("lists the places visited last under Recent, without the one on screen nor the ones gone, four at most", () => {
  const context: MenuContext = {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: "s1" },
    recent: [
      { taskId: "t1", sessionId: "s1" },
      { taskId: "t1", sessionId: "s2" },
      { taskId: "gone", sessionId: null },
      { taskId: "t1", sessionId: "gone" },
      { taskId: "t2", sessionId: null },
      { taskId: "t3", sessionId: "s3" },
      { taskId: "t1", sessionId: null },
      { taskId: "t3", sessionId: null },
    ],
  };

  expect(rowsFor("", context)).toEqual([
    [
      "Recent",
      [
        "Rate limit options (Rate limiting on the public API) → /tasks/$taskId/sessions/$sessionId",
        "Fix the double charge on billing webhooks → /tasks/$taskId",
        "Plan the SCIM sync (SSO for the console) → /tasks/$taskId/sessions/$sessionId",
        "Rate limiting on the public API → /tasks/$taskId",
      ],
    ],
    [
      "Go to",
      [
        "Archived → /archived",
        "Settings → /settings",
        "Flows → /flows",
        "Tools → /flows/tools",
        "Automations → /automations",
        "Insights → /insights",
      ],
    ],
    [
      "Create",
      [
        "New task → /new-task",
        "New session (in Rate limiting on the public API) → /tasks/$taskId/new-session",
      ],
    ],
    [
      "Rate limiting on the public API",
      [
        "Turn off → undefined",
        "Pin → undefined",
        "Rename → undefined",
        "Archive… → undefined",
      ],
    ],
  ]);
});

it("searches tasks, then sessions, then pages, the typo found in bold", () => {
  const groups = menuGroups("rate limt", {
    ...TASKS_ONLY,
    recent: [{ taskId: "t2", sessionId: null }],
  });

  expect(
    groups.map(({ heading, items }) => [
      heading,
      items.map(({ name }) => [name.text, name.marks]),
    ]),
  ).toEqual([
    [
      "Tasks",
      [
        [
          "Rate limiting on the public API",
          [
            [0, 4],
            [5, 10],
          ],
        ],
      ],
    ],
    [
      "Sessions",
      [
        [
          "Rate limit options",
          [
            [0, 4],
            [5, 10],
          ],
        ],
        ["Implement the middleware", []],
      ],
    ],
  ]);
});

it("opens a task or a session where the sidebar opens it, and asks the session to wake", () => {
  const [tasks, sessions] = menuGroups("rate", TASKS_ONLY);

  expect(tasks?.items.map(destinationOf)).toEqual([
    { to: "/tasks/$taskId", params: { taskId: "t1" } },
  ]);
  expect(sessions?.items.map(destinationOf)).toEqual([
    {
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: "t1", sessionId: "s2" },
    },
    {
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: "t1", sessionId: "s1" },
    },
  ]);
  expect(takeWake("s1")).toBe(true);
});

it("ends a row with its shortcut, its repository, its status or Off", () => {
  expect(ends("")).toEqual([
    null,
    { kind: "shortcut", shortcut: "settings" },
    null,
    null,
    null,
    null,
    { kind: "shortcut", shortcut: "new-task" },
  ]);
  expect(ends("rate")).toEqual([
    { kind: "note", text: "platform" },
    { kind: "note", text: "Off" },
    {
      kind: "status",
      session: { id: "s1", status: "unread", markedUnread: false },
    },
  ]);
  expect(ends("scim")).toEqual([
    {
      kind: "status",
      session: { id: "s3", status: "unread", markedUnread: false },
    },
  ]);
  expect(ends("double")).toEqual([{ kind: "note", text: "billing" }]);
});

it("indexes a task list ahead when the page is idle, so the first keystroke only compares", () => {
  vi.useFakeTimers();
  const prepared = structuredClone(TASKS);
  const cold = structuredClone(TASKS);
  prepareWhenIdle({ tasks: prepared, archived: null }, () => undefined);
  vi.runAllTimers();

  const preparedWork = workOn(prepared);
  const coldWork = workOn(cold);

  expect(preparedWork).toBeLessThan(coldWork);
  expect(workOn(cold)).toBe(preparedWork);
});

it("indexes nothing once its idle work is cancelled", () => {
  vi.useFakeTimers();
  const cancelled = structuredClone(TASKS);
  const cold = structuredClone(TASKS);
  prepareWhenIdle({ tasks: cancelled, archived: null }, () => undefined)();
  vi.runAllTimers();

  expect(workOn(cancelled)).toBe(workOn(cold));
});

it("ranks the task on screen and its sessions first at an equal band, before activity", () => {
  const tasks: readonly Task[] = [
    task(
      ["t1", "Rate limiting on the public API"],
      [
        {
          ...session(["s1", "Rate the middleware"]),
          lastActiveAt: "2026-11-05T09:00:00.000Z",
        },
      ],
    ),
    task(["t2", "Rate the release notes"], [session(["s2", "Rate draft"])]),
    task(["t3", "Rete the old notes"]),
  ];
  const onScreen = (taskId: string): MenuContext => ({
    ...TASKS_ONLY,
    tasks,
    onScreen: { taskId, sessionId: null },
  });

  expect(namesFound("rate", onScreen("t2"))).toEqual([
    [
      "Tasks",
      [
        "Rate the release notes",
        "Rate limiting on the public API",
        "Rete the old notes",
      ],
    ],
    ["Sessions", ["Rate draft", "Rate the middleware"]],
  ]);
  expect(namesFound("rate", onScreen("t3"))).toEqual([
    [
      "Tasks",
      [
        "Rate limiting on the public API",
        "Rate the release notes",
        "Rete the old notes",
      ],
    ],
    ["Sessions", ["Rate the middleware", "Rate draft"]],
  ]);
});

it("greys the create rows with Needs a coding agent when the agent cannot start", () => {
  const context: MenuContext = {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: null },
    rowContext: {
      ...ROW_CONTEXT,
      agentLaunchBlocks: {
        any: "Needs a coding agent.",
        of: () => "Needs a coding agent.",
      },
    },
  };
  const create = menuGroups("", context).find(
    ({ heading }) => heading === "Create",
  );

  expect(
    create?.items.map(({ name, end, disabled }) => [name.text, end, disabled]),
  ).toEqual([
    ["New task", { kind: "note", text: "Needs a coding agent" }, true],
    ["New session", { kind: "note", text: "Needs a coding agent" }, true],
  ]);
});

it("offers no new session in a picked-up task its member archived or removed, nor in a session of it", () => {
  for (const memberTaskState of ["archived", "gone"] as const) {
    const ended: Task = {
      ...task(
        ["t9", "Shard the token store"],
        [session(["s9", "Read their plan"], "off")],
      ),
      state: "off",
      pickedUp: { memberName: "Léa Moreau", memberTaskState },
    };
    for (const sessionId of [null, "s9"]) {
      const context: MenuContext = {
        ...TASKS_ONLY,
        tasks: [...TASKS, ended],
        onScreen: { taskId: "t9", sessionId },
      };
      const create = menuGroups("", context).find(
        ({ heading }) => heading === "Create",
      );

      expect(create?.items.map(({ name }) => name.text)).toEqual(["New task"]);
      expect(
        menuGroups("new session", context).flatMap(({ items }) =>
          items.map(({ id }) => id),
        ),
      ).not.toContain("create:session");
    }
  }
});

it("runs a task action through the menu's row actions, and takes a rename's outcome from it", async () => {
  const ran: string[] = [];
  const effects: MenuEffects = {
    go: () => Promise.resolve("stayed"),
    runRowAction: (target, id) => {
      ran.push(`${id} ${target.task.id}`);
      return id === "rename"
        ? { kind: "renamed", renamed: Promise.resolve("navigated") }
        : { kind: "ran" };
    },
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  };
  const context: MenuContext = {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: null },
  };
  const actions = menuGroups("", context).at(-1)?.items ?? [];

  const outcomes = await Promise.all(actions.map((item) => item.run(effects)));

  expect(ran).toEqual(["turn t1", "pin t1", "rename t1", "archive t1"]);
  expect(outcomes).toEqual(["stayed", "stayed", "navigated", "stayed"]);
});

function actionRows(context: MenuContext) {
  return menuGroups("", context)
    .at(-1)
    ?.items.map(({ name, disabled }) => [name.text, disabled]);
}

it("lists Mark as unread greyed when the session on screen already shows as unread, offers it on a working one, and leaves it out on the task view", () => {
  const onSession: MenuContext = {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: "s1" },
    rowContext: { ...ROW_CONTEXT, shownSessionId: "s1" },
  };
  const onTask: MenuContext = {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: null },
  };
  expect(actionRows(onSession)).toEqual([
    ["Turn off", false],
    ["Pin", false],
    ["Rename", false],
    ["Mark as unread", true],
    ["Archive…", false],
  ]);
  expect(
    actionRows({
      ...onSession,
      rowContext: { ...onSession.rowContext, statusOf: () => "working" },
    })?.at(-2),
  ).toEqual(["Mark as unread", false]);
  expect(actionRows(onTask)).toEqual([
    ["Turn off", false],
    ["Pin", false],
    ["Rename", false],
    ["Archive…", false],
  ]);
});

it("offers Label this task before Archive…, only where I may change its labels", () => {
  const onTask: MenuContext = {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: null },
  };
  expect(actionRows({ ...onTask, labels: true })?.slice(-2)).toEqual([
    ["Label this task", false],
    ["Archive…", false],
  ]);
  expect(actionRows(onTask)).not.toContainEqual(["Label this task", false]);
  expect(
    menuGroups("label", { ...TASKS_ONLY, labels: true }).flatMap(({ items }) =>
      items.map(({ name }) => name.text),
    ),
  ).not.toContain("Label this task");
});

it("asks for the label once the menu closed, as its shortcut does", async () => {
  const fireShortcut = vi
    .fn<MenuEffects["fireShortcut"]>()
    .mockResolvedValue("stayed");
  const [group] = menuGroups("label this", {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: null },
    labels: true,
  });

  await group?.items[0]?.run({ fireShortcut } as unknown as MenuEffects);

  expect(fireShortcut).toHaveBeenCalledWith("label-task");
});

it("leaves Archive… out while the task's worktree is being created", () => {
  const creating: Task = {
    ...task(["t1", "Rate limiting on the public API"]),
    worktree: {
      kind: "worktree",
      status: "creating",
      path: null,
      failure: null,
    },
  };

  expect(
    actionRows({
      ...TASKS_ONLY,
      tasks: [creating],
      onScreen: { taskId: "t1", sessionId: null },
    }),
  ).toEqual([
    ["Turn off", false],
    ["Pin", false],
    ["Rename", false],
  ]);
});

it("searches the archives after the sessions and before the pages, four at most, the most recently archived first", () => {
  expect(namesFound("rate", WITH_ARCHIVED)).toEqual([
    ["Tasks", ["Rate limiting on the public API"]],
    ["Sessions", ["Rate limit options", "Implement the middleware"]],
    [
      "Archived",
      [
        "Rate card export 4",
        "Rate card export 3",
        "Rate card export 2",
        "Rate card export 1",
      ],
    ],
  ]);
  expect(namesFound("bench", WITH_ARCHIVED)).toEqual([
    ["Archived", ["Benchmark against staging"]],
  ]);
  expect(namesFound("archi", WITH_ARCHIVED)).toEqual([["Go to", ["Archived"]]]);
});

it("ranks a live session above an archived one of a close name, so Enter opens the live one until the query tells them apart", () => {
  const benchmarks: MenuContext = {
    ...WITH_ARCHIVED,
    tasks: [task(["t9", "Load testing"], [session(["s9", "Benchmarks"])])],
  };

  expect(namesFound("benchmark", benchmarks)).toEqual([
    ["Sessions", ["Benchmarks"]],
    ["Archived", ["Benchmark against staging"]],
  ]);
  expect(namesFound("benchmark against", benchmarks)).toEqual([
    ["Archived", ["Benchmark against staging"]],
  ]);
});

it("shows no Archived group while nothing is typed nor before the archives are loaded", () => {
  expect(namesFound("", WITH_ARCHIVED)).toEqual(namesFound("", TASKS_ONLY));
  expect(namesFound("bench", TASKS_ONLY)).toEqual([]);
});

it("indexes the archives ahead when the page is idle, then says the menu is prepared", () => {
  vi.useFakeTimers();
  const archived = structuredClone(ARCHIVED);
  const cold = structuredClone(ARCHIVED);
  const prepared = vi.fn<() => void>();
  prepareWhenIdle({ tasks: TASKS, archived }, prepared);

  expect(prepared).not.toHaveBeenCalled();
  vi.runAllTimers();

  expect(prepared).toHaveBeenCalledOnce();
  expect(archiveWork(archived)).toBeLessThan(archiveWork(cold));
});

const copyLink = vi.fn<() => Promise<boolean>>();
const copyPath = vi.fn<() => Promise<boolean>>();
const announceLink = vi.fn<() => void>();
const announcePath = vi.fn<() => void>();

const PAUSE_REASON =
  "Paused: update Verdikt to 0.4.0 or later. See the banner.";

const LINK: CopyChoice = {
  kind: "link",
  label: "Copy link",
  icon: Link2,
  copy: copyLink,
  announce: announceLink,
  disabledReason: null,
};

const PATH: CopyChoice = {
  kind: "path",
  label: "Copy path",
  icon: Copy,
  copy: copyPath,
  announce: announcePath,
  disabledReason: null,
};

function onDocument(...choices: CopyChoice[]): MenuContext {
  return { ...TASKS_ONLY, shownDocument: { name: "plan.md", choices } };
}

function documentRows(context: MenuContext, query = "") {
  return menuGroups(query, context)
    .find(({ heading }) => heading === "plan.md")
    ?.items.map(({ id, name, context: detail, disabled }) => [
      id,
      name.text,
      detail?.text ?? null,
      disabled,
    ]);
}

it("lists no copy row while no document is shown", () => {
  expect(
    menuGroups("copy", TASKS_ONLY).flatMap(({ items }) =>
      items.map(({ id }) => id),
    ),
  ).not.toContain("document:copy-path");
  expect(documentRows(TASKS_ONLY)).toBeUndefined();
});

it("lists the copies of the shown document under its name, one or two by what it offers", () => {
  const both = onDocument(LINK, PATH);
  const pathAlone = onDocument(PATH);
  const linkAlone = onDocument(LINK);
  const neither = onDocument();

  expect(documentRows(both)).toEqual([
    ["document:copy-link", "Copy link", null, false],
    ["document:copy-path", "Copy path", null, false],
  ]);
  expect(documentRows(pathAlone)).toEqual([
    ["document:copy-path", "Copy path", null, false],
  ]);
  expect(documentRows(linkAlone)).toEqual([
    ["document:copy-link", "Copy link", null, false],
  ]);
  expect(documentRows(neither)).toBeUndefined();
  expect(documentRows(both, "copy pa")).toEqual([
    ["document:copy-path", "Copy path", null, false],
  ]);
});

it("greys the link row with its reason while sharing is paused", () => {
  const paused = onDocument(
    {
      ...LINK,
      copy: () => Promise.resolve(false),
      disabledReason: { text: PAUSE_REASON },
    },
    PATH,
  );

  expect(documentRows(paused)).toEqual([
    ["document:copy-link", "Copy link", PAUSE_REASON, true],
    ["document:copy-path", "Copy path", null, false],
  ]);
});

it("runs the right copy, says what it copied, and stays where it is", async () => {
  copyLink.mockReset().mockResolvedValue(false);
  copyPath.mockReset().mockResolvedValue(true);
  announceLink.mockReset();
  announcePath.mockReset();
  const effects: MenuEffects = {
    go: () => Promise.resolve("navigated"),
    runRowAction: () => ({ kind: "ran" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  };
  const items =
    menuGroups("", onDocument(LINK, PATH)).find(
      ({ heading }) => heading === "plan.md",
    )?.items ?? [];

  const path = await items[1]?.run(effects);
  expect(copyPath).toHaveBeenCalledTimes(1);
  expect(announcePath).toHaveBeenCalledTimes(1);
  expect(copyLink).not.toHaveBeenCalled();
  const link = await items[0]?.run(effects);

  expect([link, path]).toEqual(["stayed", "stayed"]);
  expect(copyLink).toHaveBeenCalledTimes(1);
  expect(announceLink).not.toHaveBeenCalled();
});

it.each(["report", "report a prob"])(
  "puts Report a problem… first for %j, before the Reports section",
  (query) => {
    const [first] = menuGroups(query, TASKS_ONLY);
    expect(first?.items.map(({ name }) => name.text)).toEqual([
      "Report a problem…",
      "Copy diagnostics",
    ]);
  },
);

it("keeps Settings > General right after the ways to report", () => {
  expect(rowsFor("report").slice(1)).toEqual([
    ["Settings", ["General → /settings/general"]],
  ]);
});

it("keeps the lists in their order for anything else than report", () => {
  expect(rowsFor("rep").map(([heading]) => heading)).toEqual([
    "Settings",
    "Help",
  ]);
  expect(rowsFor("problem").map(([heading]) => heading)).toEqual(["Help"]);
});

it("offers the flow of the task on screen in its own group, after Recent and before Go to, each entry with its shortcut", () => {
  const ran: string[] = [];
  const context: MenuContext = {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: null },
    flow: {
      flowName: "ship",
      entries: [
        {
          id: "next-step",
          label: "Next step: /open-pr",
          shortcut: "next-flow-step",
          link: null,
        },
        {
          id: "open-graph",
          label: "Open flow graph",
          shortcut: "toggle-flow-graph",
          link: null,
        },
      ],
      run: (id) => {
        ran.push(id);
      },
    },
  };

  const groups = menuGroups("", context);
  const flow = groups.find(({ heading }) => heading === "Flow · /ship");
  expect(groups.map(({ heading }) => heading).slice(0, 2)).toEqual([
    "Flow · /ship",
    "Go to",
  ]);
  expect(flow?.items.map(({ name, end }) => [name.text, end])).toEqual([
    ["Next step: /open-pr", { kind: "shortcut", shortcut: "next-flow-step" }],
    ["Open flow graph", { kind: "shortcut", shortcut: "toggle-flow-graph" }],
  ]);

  void flow?.items[1]?.run({
    go: () => Promise.resolve("navigated"),
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  });
  expect(ran).toEqual(["open-graph"]);
});

it("finds a flow entry by its name and leaves the group out when the task has no flow", () => {
  const context: MenuContext = {
    ...TASKS_ONLY,
    onScreen: { taskId: "t1", sessionId: null },
    flow: {
      flowName: "ship",
      entries: [
        {
          id: "open-graph",
          label: "Open flow graph",
          shortcut: "toggle-flow-graph",
          link: null,
        },
      ],
      run: () => undefined,
    },
  };

  expect(namesFound("graph", context)).toEqual([
    ["Flow · /ship", ["Open flow graph"]],
  ]);
  expect(
    menuGroups("", { ...context, flow: null }).map(({ heading }) => heading),
  ).not.toContain("Flow · /ship");
});

function flowSummary(name: string, launchable = true): FlowSummary {
  return {
    id: `project:/repo:${name}`,
    token: `/${name}`,
    name,
    description: "Plan, build, test and review, then open the PR",
    level: "project",
    repoPath: "/repo",
    stepCount: 3,
    launchAsk: "inputs",
    inputs: [],
    onCheckout: false,
    launchable,
    problem: launchable ? null : "Its step 2 is missing",
    local: null,
    deletedLocally: false,
    labels: [],
  };
}

it("finds a tool by its name or its description once something is typed, and opens the page of the one chosen", async () => {
  const went: unknown[] = [];
  const find = toolSummary({
    name: "clients/find",
    description: "Find a client by name.",
  });
  const context: MenuContext = {
    ...TASKS_ONLY,
    tools: toolGroups({ platform: [find] }),
  };

  expect(menuGroups("", context).map(({ heading }) => heading)).not.toContain(
    "Tools",
  );
  expect(namesFound("by name", context)).toEqual([["Tools", ["clients/find"]]]);
  const [group] = menuGroups("clients/find", context);
  expect(group?.items[0]?.end).toBeNull();

  await group?.items[0]?.run({
    go: (destination) => {
      went.push(destination);
      return Promise.resolve("navigated");
    },
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  });
  expect(went).toEqual([
    {
      to: "/flows/tools/$",
      params: { _splat: "clients/find" },
      search: { repo: toolRepoId("platform") },
    },
  ]);
});

it("names the repository of a tool only when several are connected", () => {
  const context: MenuContext = {
    ...TASKS_ONLY,
    tools: toolGroups({
      platform: [toolSummary({ name: "clients/find" })],
      website: [toolSummary({ name: "clients/find" })],
    }),
  };

  expect(
    menuGroups("clients/find", context)[0]?.items.map(({ id, end }) => [
      id,
      end,
    ]),
  ).toEqual([
    [
      `tool:${toolRepoId("platform")}:clients/find`,
      { kind: "note", text: "platform" },
    ],
    [
      `tool:${toolRepoId("website")}:clients/find`,
      { kind: "note", text: "website" },
    ],
  ]);
});

it("lists the repository's flows only once something is typed, first, and opens the chosen one's form", async () => {
  const went: unknown[] = [];
  const context: MenuContext = {
    ...TASKS_ONLY,
    flows: [flowSummary("ship"), flowSummary("ship-docs", false)],
  };

  expect(menuGroups("", context).map(({ heading }) => heading)).not.toContain(
    "Flows",
  );
  const groups = menuGroups("ship", context);
  expect(groups[0]?.heading).toBe("Flows");
  expect(
    groups[0]?.items.map(({ name, disabled }) => [name.text, disabled]),
  ).toEqual([
    ["/ship", false],
    ["/ship-docs", true],
  ]);

  await groups[0]?.items[0]?.run({
    go: (destination) => {
      went.push(destination);
      return Promise.resolve("navigated");
    },
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  });
  expect(went).toEqual([
    { to: "/new-task", search: { flow: "project:/repo:ship" } },
  ]);
});

it("offers a flow whose working tree differs from its base twice, the base first, and runs the local one from the working tree", async () => {
  const went: unknown[] = [];
  const context: MenuContext = {
    ...TASKS_ONLY,
    flows: [
      {
        ...flowSummary("ship"),
        local: { files: 2, only: false, outdated: false, branch: "feat/ship" },
        deletedLocally: false,
        labels: [],
      },
      {
        ...flowSummary("spike"),
        local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
        deletedLocally: false,
        labels: [],
      },
    ],
  };

  const [flows] = menuGroups("s", context);
  expect(flows?.heading).toBe("Flows");
  expect(
    flows?.items.map(({ name, end }) => [
      name.text,
      end?.kind === "note" ? end.text : null,
    ]),
  ).toEqual([
    ["/ship", null],
    ["/ship · feat/ship", "2 files differ"],
    ["/spike", null],
  ]);

  await flows?.items[1]?.run({
    go: (destination) => {
      went.push(destination);
      return Promise.resolve("navigated");
    },
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo: () => Promise.resolve("stayed"),
    opener: null,
  });
  expect(went).toEqual([
    {
      to: "/new-task",
      search: { flow: "project:/repo:ship", from: "local" },
    },
  ]);
});

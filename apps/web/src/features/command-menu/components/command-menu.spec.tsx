import type { OpenInList, Session, Task } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouter,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { settleWithoutAct } from "~/__tests__/settle-without-act";
import { CommandMenu } from "~/features/command-menu/components/command-menu";
import { useSessionStatusActions } from "~/hooks/use-session-statuses";
import { agentQuery, agentsQuery } from "~/lib/agent-queries";
import { openInQuery, taskListQuery } from "~/lib/host-queries";
import { onPageAsk } from "~/lib/problem-report-ask";
import type { Place } from "~/lib/recent-places";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  openInList: vi.fn<() => Promise<unknown>>(),
  find: vi.fn<() => Promise<unknown>>(),
  turnTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  pinTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  copy: vi.fn<(text: string) => Promise<void>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
  taskRuns: vi.fn<() => Promise<unknown>>(),
}));

const idle = vi.hoisted(() => new Set<() => void>());

vi.mock("~/lib/when-idle", () => ({
  whenIdle: (run: () => void) => {
    const slot = () => {
      run();
    };
    idle.add(slot);
    return () => {
      idle.delete(slot);
    };
  },
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifySaveRefused: vi.fn(),
    notifyFailure: failureNoticeOn(host.notify),
  };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    label: {
      tasks: () => new Promise(() => undefined),
      used: () => new Promise(() => undefined),
    },
    comment: { listUnread: () => new Promise(() => undefined) },
    server: { get: () => new Promise(() => undefined) },
    preference: {
      get: () => new Promise(() => undefined),
      set: () => new Promise(() => undefined),
    },
    task: {
      archive: () => new Promise(() => undefined),
      archiveSettled: () => new Promise(() => undefined),
      restore: () => new Promise(() => undefined),
      restoreSettled: () => new Promise(() => undefined),
      restoreWorktree: () => new Promise(() => undefined),
      list: () => host.list(),
      create: () => new Promise(() => undefined),
      worktreePresence: () => new Promise(() => undefined),
      turn: (input: unknown) => host.turnTask(input),
      pin: (input: unknown) => host.pinTask(input),
      unpin: (input: unknown) => host.pinTask(input),
    },
    session: {
      archive: () => new Promise(() => undefined),
      restore: () => new Promise(() => undefined),
      turn: () => new Promise(() => undefined),
      markUnread: () => new Promise(() => undefined),
    },
    openIn: {
      list: () => host.openInList(),
      openTask: () => new Promise(() => undefined),
    },
    repo: { list: () => new Promise(() => undefined) },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: () => host.find(),
    },
    team: {
      pickUp: () => new Promise(() => undefined),
      putDown: () => new Promise(() => undefined),
    },
    tool: { groups: () => new Promise(() => undefined) },
    flow: {
      list: () => new Promise(() => undefined),
      taskRuns: () => host.taskRuns(),
      run: () => new Promise(() => undefined),
      next: () => new Promise(() => undefined),
      rerunStep: () => new Promise(() => undefined),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: null,
  };
});

type Shown = { open: boolean; show: () => void };

type MenuOptions = {
  tasks?: Task[] | null;
  onScreen?: Place | null;
  recent?: Place[];
  opener?: HTMLElement | null;
  agentMissing?: boolean;
  prepared?: boolean;
  open?: boolean;
};

const scrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

const OPEN_IN: OpenInList = {
  items: [
    { id: "zed", kind: "editor", name: "Zed", hidden: false },
    { id: "finder", kind: "finder", name: "Finder", hidden: false },
  ],
  detected: true,
};

function session([id, title]: [string, string]): Session {
  return {
    id,
    title,
    status: "idle",
    markedUnread: false,
    state: "on",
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
    repoName: "platform",
    branch: id === "t1" ? "verdikt/rate-limiting" : null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/repos/platform",
      failure: null,
    },
    state: "on",
  };
}

const TASKS: Task[] = [
  task(
    ["t1", "Rate limiting on the public API"],
    [
      session(["s1", "Implement the middleware"]),
      session(["s2", "Rate limit options"]),
    ],
  ),
  ...Array.from({ length: 6 }, (_, index) =>
    task(
      [`r${index}`, `Rate card ${index}`],
      [session([`r${index}s`, `Rate check ${index}`])],
    ),
  ),
];

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.turnTask.mockResolvedValue(null);
  host.pinTask.mockResolvedValue(null);
  host.copy.mockResolvedValue();
  host.taskRuns.mockReturnValue(new Promise(() => undefined));
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: host.copy },
  });
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  idle.clear();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (scrollIntoView === undefined) {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  } else {
    Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  }
});

function OpenMenu({
  open,
  onOpenChange,
  onScreen,
  opener,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScreen: Place | null;
  opener: HTMLElement | null;
}) {
  const router = useRouter();
  return (
    <CommandMenu
      open={open}
      opener={opener}
      onOpenChange={onOpenChange}
      router={router}
      onScreen={onScreen}
      documentOnScreen={null}
      archived={null}
      onSearch={() => undefined}
      onFieldFocus={() => undefined}
    />
  );
}

async function renderMenu(options: MenuOptions = {}) {
  const mounted = await mountMenu(options);
  return { ...mounted, field: screen.getByRole("combobox") };
}

async function mountMenu({
  tasks = [],
  onScreen = null,
  recent = [],
  opener = null,
  agentMissing = false,
  prepared = true,
  open = true,
}: MenuOptions = {}) {
  const shown: Shown = { open, show: () => undefined };
  const onOpenChange = vi.fn((next: boolean) => {
    shown.open = next;
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (tasks !== null) {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks,
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  }
  queryClient.setQueryData(openInQuery().queryKey, OPEN_IN);
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  queryClient.setQueryData(agentQuery("codex").queryKey, {
    installation: null,
  });
  queryClient.setQueryData(agentQuery("claude").queryKey, {
    installation: agentMissing
      ? null
      : { path: "/usr/local/bin/claude", version: "2.1.0" },
  });
  localStorage.setItem("verdikt:recent-places", JSON.stringify(recent));
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <ShownMenu
          shown={shown}
          onOpenChange={onOpenChange}
          onScreen={onScreen}
          opener={opener}
        />
        <Outlet />
      </>
    ),
  });
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  });
  const section = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings/$section",
    component: () => null,
  });
  const taskView = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId",
    component: () => null,
  });
  const sessionView = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId/sessions/$sessionId",
    component: () => null,
  });
  const newTask = createRoute({
    getParentRoute: () => rootRoute,
    path: "/new-task",
    component: () => null,
  });
  const newSession = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId/new-session",
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      home,
      section,
      taskView,
      sessionView,
      newTask,
      newSession,
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
  if (open) {
    await screen.findByRole("group", { name: "Go to" });
  }
  if (prepared) {
    prepareAtRest();
  }
  return {
    show: () => {
      shown.show();
    },
    onOpenChange,
    pathname: () => router.state.location.pathname,
    href: () => router.state.location.href,
  };
}

function ShownMenu({
  shown,
  ...props
}: {
  shown: Shown;
  onOpenChange: (open: boolean) => void;
  onScreen: Place | null;
  opener: HTMLElement | null;
}) {
  const [open, setOpen] = useState(shown.open);
  useEffect(() => {
    shown.show = () => {
      flushSync(() => {
        setOpen(true);
      });
    };
  }, [shown]);
  return (
    <OpenMenu
      {...props}
      open={open}
      onOpenChange={(next) => {
        props.onOpenChange(next);
        setOpen(next);
      }}
    />
  );
}

function prepareAtRest(): void {
  for (const slot of idle) {
    idle.delete(slot);
    act(slot);
  }
}

function expectGroups(names: string[]): void {
  const groups = names.map((name) => screen.getByRole("group", { name }));
  expect(screen.getAllByRole("group", { name: /./u })).toEqual(groups);
}

function type(field: HTMLElement, value: string): void {
  fireEvent.change(field, { target: { value } });
}

async function withoutAct(run: () => void): Promise<void> {
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    run();
  } finally {
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
  await settleWithoutAct();
}

function typeNatively(field: HTMLElement, value: string): void {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function pressNatively(field: HTMLElement, key: string): void {
  field.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
}

function rows(): (string | null)[] {
  return screen.getAllByRole("option").map((option) => option.textContent);
}

function groupRows(name: string): (string | null)[] {
  return within(screen.getByRole("group", { name }))
    .getAllByRole("option")
    .map((option) => option.textContent);
}

function selected(): string | null {
  return (
    screen
      .getAllByRole("option")
      .find((option) => option.getAttribute("aria-selected") === "true")
      ?.textContent ?? null
  );
}

it("offers Archived, Settings, Flows, Tools, Automations and Insights under Go to before anything is typed, the first selected", async () => {
  const { field } = await renderMenu();

  expect(field).toHaveAttribute(
    "placeholder",
    "Go to a task, a session, a document, or run a command…",
  );
  expect(screen.getByRole("group", { name: "Go to" })).toBeInTheDocument();
  expect(rows()).toEqual([
    "Archived",
    "Settings",
    "Flows",
    "Tools",
    "Automations",
    "Insights",
    "New task",
  ]);
  expect(selected()).toBe("Archived");
  expect(screen.getByText("Navigate")).toBeInTheDocument();
  expect(screen.getByText("Close")).toBeInTheDocument();
});

it("finds the sections of the settings, four at most, the typed letters in bold", async () => {
  const { field } = await renderMenu();

  type(field, "sett");

  expect(rows()).toEqual([
    "Settings",
    "Not sent",
    "General",
    "Appearance",
    "Notifications",
    "Shortcuts",
  ]);
  const [settings, , general] = screen.getAllByRole("option");
  expect(
    within(settings ?? document.body).getByText("Sett", { selector: "mark" }),
  ).toBeInTheDocument();
  expect(
    within(general ?? document.body).queryAllByText(
      (_, element) => element?.tagName === "MARK",
    ),
  ).toEqual([]);
});

it("finds a section through a typo", async () => {
  const { field } = await renderMenu();

  type(field, "shrtcuts");

  expect(rows()).toEqual(["Shortcuts"]);
  expect(
    screen.getByText("Shortcuts", { selector: "mark" }),
  ).toBeInTheDocument();
});

it("says what found nothing, and what the menu searches", async () => {
  const { field } = await renderMenu();

  type(field, "zzgl ");

  expect(screen.queryAllByRole("option")).toEqual([]);
  expect(screen.getByRole("status")).toHaveTextContent(
    "No results for “zzgl”This menu searches the names of tasks, sessions, documents and pages.",
  );
});

it("selects the first row again at each keystroke, and wraps from the first to the last", async () => {
  const { field } = await renderMenu();
  type(field, "sett");
  fireEvent.keyDown(field, { key: "ArrowDown" });
  expect(selected()).toBe("Not sent");

  type(field, "setti");
  expect(selected()).toBe("Settings");

  fireEvent.keyDown(field, { key: "ArrowUp" });
  expect(selected()).toBe("Shortcuts");
});

it("opens the selected page on Enter and closes", async () => {
  const { field, onOpenChange, pathname } = await renderMenu();
  type(field, "shrtcuts");

  fireEvent.keyDown(field, { key: "Enter" });

  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  await vi.waitFor(() => {
    expect(pathname()).toBe("/settings/shortcuts");
  });
});

it("lists the recent places but the one on screen and the ones gone, before Go to", async () => {
  await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
    recent: [
      { taskId: "t1", sessionId: "s1" },
      { taskId: "gone", sessionId: null },
      { taskId: "t1", sessionId: "s2" },
      { taskId: "t1", sessionId: null },
    ],
  });

  const recentGroup = screen.getByRole("group", { name: "Recent" });
  const goTo = screen.getByRole("group", { name: "Go to" });
  expect(
    recentGroup.compareDocumentPosition(goTo) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(groupRows("Recent")).toEqual([
    "Rate limit optionsRate limiting on the public API",
    "Rate limiting on the public APIplatform",
  ]);
  expect(groupRows("Go to")).toEqual([
    "Archived",
    "Settings",
    "Flows",
    "Tools",
    "Automations",
    "Insights",
  ]);
});

it("leaves Recent out before any visit", async () => {
  await renderMenu({ tasks: TASKS });

  expect(
    screen.queryByRole("group", { name: "Recent" }),
  ).not.toBeInTheDocument();
  expect(rows()).toEqual([
    "Archived",
    "Settings",
    "Flows",
    "Tools",
    "Automations",
    "Insights",
    "New task",
  ]);
});

it("searches tasks then sessions, five and four at most, the found letters in bold", async () => {
  const { field } = await renderMenu({ tasks: TASKS });

  type(field, "rate limt");

  expect(groupRows("Tasks")).toEqual([
    "Rate limiting on the public APIplatform",
  ]);
  expect(groupRows("Sessions")).toEqual([
    "Rate limit optionsRate limiting on the public API",
    "Implement the middlewareRate limiting on the public API",
  ]);
  expect(selected()).toBe("Rate limiting on the public APIplatform");

  type(field, "rate");

  expect(groupRows("Tasks")).toHaveLength(5);
  expect(groupRows("Sessions")).toHaveLength(4);
  expect(
    within(screen.getByRole("group", { name: "Tasks" })).getAllByText("Rate", {
      selector: "mark",
    }),
  ).toHaveLength(5);
});

it("leaves the tasks out of a keystroke that would index them all, says nothing is missing, and shows them once indexed", async () => {
  const { field } = await renderMenu({
    tasks: TASKS.map((listed) => ({ ...listed })),
    prepared: false,
  });
  const clock = { now: performance.now() };
  const spent = vi
    .spyOn(performance, "now")
    .mockImplementation(() => (clock.now += 1000));

  type(field, "rate limt");
  spent.mockRestore();

  expect(
    screen.queryByRole("group", { name: "Tasks" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  prepareAtRest();

  expect(groupRows("Tasks")).toEqual([
    "Rate limiting on the public APIplatform",
  ]);
});

it("opens the task chosen on Enter", async () => {
  const { field, onOpenChange, pathname } = await renderMenu({
    tasks: TASKS,
  });
  type(field, "rate limt");

  fireEvent.keyDown(field, { key: "Enter" });

  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  await vi.waitFor(() => {
    expect(pathname()).toBe("/tasks/t1");
  });
});

it("records the command run, never what it was run on", async () => {
  const info = vi.spyOn(console, "info").mockReturnValue();
  const { field } = await renderMenu({ tasks: TASKS });
  type(field, "rate limt");

  fireEvent.keyDown(field, { key: "Enter" });

  expect(info).toHaveBeenCalledExactlyOnceWith(
    'verdikt:activity {"kind":"command","name":"task"}',
  );
  info.mockRestore();
});

it("opens the session chosen on Enter", async () => {
  const { field, pathname } = await renderMenu({
    tasks: TASKS,
  });
  type(field, "middleware");

  fireEvent.keyDown(field, { key: "Enter" });

  await vi.waitFor(() => {
    expect(pathname()).toBe("/tasks/t1/sessions/s1");
  });
});

it("opens the best match of what was typed on an Enter pressed in the tick that opened the menu, before the list shows", async () => {
  const { show, onOpenChange, pathname } = await mountMenu({
    tasks: TASKS,
    open: false,
  });

  await withoutAct(() => {
    show();
    const field = screen.getByRole("combobox");
    typeNatively(field, "rate limt");
    pressNatively(field, "Enter");
  });

  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  await vi.waitFor(() => {
    expect(pathname()).toBe("/tasks/t1");
  });
});

it("opens the best match of what was typed on an Enter pressed while the tasks are not indexed yet", async () => {
  const { field, onOpenChange, pathname } = await renderMenu({
    tasks: TASKS.map((listed) => ({ ...listed })),
    prepared: false,
  });
  const clock = { now: performance.now() };
  const spent = vi
    .spyOn(performance, "now")
    .mockImplementation(() => (clock.now += 1000));
  type(field, "rate limt");
  spent.mockRestore();

  fireEvent.keyDown(field, { key: "Enter" });

  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  await vi.waitFor(() => {
    expect(pathname()).toBe("/tasks/t1");
  });
});

it("asks the host nothing when the task list and Open in are already in the cache", async () => {
  await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
  });

  expect(host.list).not.toHaveBeenCalled();
  expect(host.openInList).not.toHaveBeenCalled();
  expect(host.find).not.toHaveBeenCalled();
});

it("searches only the tasks of the space shown", async () => {
  const theirs = {
    ...task(["t9", "Rate card for Northwind"]),
    orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  };
  const { field } = await renderMenu({
    tasks: [...TASKS, theirs],
  });

  type(field, "rate");

  await vi.waitFor(() => {
    prepareAtRest();
    expect(groupRows("Tasks")).toContain(
      "Rate limiting on the public APIplatform",
    );
  });
  expect(screen.queryByText("Rate card for Northwind")).not.toBeInTheDocument();
});

it("reads the task list once when the cache is empty, and searches it", async () => {
  host.list.mockResolvedValue({
    tasks: TASKS,
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const { field } = await renderMenu({ tasks: null });

  type(field, "middleware");

  await vi.waitFor(() => {
    prepareAtRest();
    expect(screen.getByRole("group", { name: "Sessions" })).toBeInTheDocument();
  });
  expect(host.list).toHaveBeenCalledOnce();
});

it("offers Create and the actions of the session's task, named after it, after Go to", async () => {
  await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
  });

  expectGroups(["Go to", "Create", "Rate limiting on the public API"]);
  expect(groupRows("Create")).toEqual([
    "New task",
    "New sessionin Rate limiting on the public API",
  ]);
  expect(groupRows("Rate limiting on the public API")).toEqual([
    "Open in Zed",
    "Open in Finder",
    "Turn off",
    "Pin",
    "Rename",
    "Mark as unreadImplement the middleware",
    "Copy branch nameverdikt/rate-limiting",
    "Archive…",
  ]);
});

it("greys New task and New session with Needs a coding agent when the agent is missing, and runs neither", async () => {
  const { field, onOpenChange, pathname } = await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
    agentMissing: true,
  });

  expect(groupRows("Create")).toEqual([
    "New taskNeeds a coding agent",
    "New sessionin Rate limiting on the public APINeeds a coding agent",
  ]);
  expect(
    within(screen.getByRole("group", { name: "Create" }))
      .getAllByRole("option")
      .map((option) => option.getAttribute("aria-disabled")),
  ).toEqual(["true", "true"]);

  type(field, "new task");
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: /New task/u }));

  expect(onOpenChange).not.toHaveBeenCalled();
  expect(pathname()).toBe("/");
});

it("draws New task with the sidebar's pen, and Open in with the icon of the editor it opens", async () => {
  await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
  });

  expect(screen.getByRole("option", { name: "New task" }).innerHTML).toContain(
    "lucide-square-pen",
  );
  expect(
    screen.getByRole("option", { name: "Open in Zed" }).innerHTML,
  ).toContain("lucide-app-window");
  expect(
    screen.getByRole("option", { name: "Open in Finder" }).innerHTML,
  ).toContain("lucide-folder-open");
});

it.each([
  { verb: "offers", state: "works", markedUnread: false, disabled: "false" },
  {
    verb: "greys",
    state: "works and is already marked unread",
    markedUnread: true,
    disabled: "true",
  },
] as const)(
  "$verb Mark as unread when the session on screen $state",
  async ({ markedUnread, disabled }) => {
    const statuses = renderHook(() => useSessionStatusActions()).result.current;
    act(() => {
      statuses.replace([
        { sessionId: "s1", status: "working", markedUnread, silent: false },
      ]);
    });

    await renderMenu({
      tasks: TASKS,
      onScreen: { taskId: "t1", sessionId: "s1" },
    });

    expect(
      screen.getByRole("option", { name: /^Mark as unread/u }),
    ).toHaveAttribute("aria-disabled", disabled);
    act(() => {
      statuses.replace([]);
    });
  },
);

it("leaves Mark as unread out on the task view, and Copy branch name for a task with no branch", async () => {
  await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "r0", sessionId: null },
  });

  expect(groupRows("Rate card 0")).toEqual([
    "Open in Zed",
    "Open in Finder",
    "Turn off",
    "Pin",
    "Rename",
    "Archive…",
  ]);
});

it("offers neither New session nor the task's actions outside a task", async () => {
  await renderMenu({ tasks: TASKS });

  expect(groupRows("Create")).toEqual(["New task"]);
  expectGroups(["Go to", "Create"]);
});

it.each([
  ["zed", ["Open in Zed"]],
  [
    "sesion",
    [
      "New sessionin Rate limiting on the public API",
      "Report a problem with this session…Session",
    ],
  ],
  ["copy brnch", ["Copy branch nameverdikt/rate-limiting"]],
])(
  "finds the create and action rows by their label: %s",
  async (query, found) => {
    const { field } = await renderMenu({
      tasks: TASKS,
      onScreen: { taskId: "t1", sessionId: "s1" },
    });

    type(field, query);

    expect(rows()).toEqual(found);
  },
);

it("puts Open in of the task shown before the Open in page of Settings", async () => {
  const { field } = await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
  });

  type(field, "open in");

  expect(rows()).toEqual(["Open in Zed", "Open in Finder", "Open in"]);
});

it("runs an action that stays, closes, and gives the focus back to what had it", async () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  const { field, pathname } = await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
    opener,
  });
  type(field, "copy brnch");

  fireEvent.keyDown(field, { key: "Enter" });

  expect(host.copy).toHaveBeenCalledWith("verdikt/rate-limiting");
  await vi.waitFor(() => {
    expect(opener).toHaveFocus();
  });
  expect(pathname()).toBe("/");
  opener.remove();
});

it("reports a problem on Enter, naming what had the focus before the menu", async () => {
  const opener = document.createElement("textarea");
  document.body.append(opener);
  const asked = vi.fn();
  const stop = onPageAsk(asked);
  const { field } = await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
    opener,
  });
  type(field, "report");

  fireEvent.keyDown(field, { key: "Enter" });

  expect(asked).toHaveBeenCalledExactlyOnceWith(
    "report",
    expect.objectContaining({ opener }),
  );
  stop();
  opener.remove();
});

it("turns the task off from the menu, and says so", async () => {
  const { field } = await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
  });
  type(field, "turn");

  fireEvent.keyDown(field, { key: "Enter" });

  await vi.waitFor(() => {
    expect(host.turnTask).toHaveBeenCalledWith({ taskId: "t1", state: "off" });
  });
  expect(host.notify).toHaveBeenCalledWith("TASK.TURNED_OFF");
});

it("opens the task view to rename the task, and leaves the focus to it", async () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  const { field, href } = await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: "s1" },
    opener,
  });
  type(field, "rename");

  fireEvent.keyDown(field, { key: "Enter" });

  await vi.waitFor(() => {
    expect(href()).toBe("/tasks/t1?rename=true");
  });
  expect(opener).not.toHaveFocus();
  opener.remove();
});

it.each([
  ["new task", "/new-task"],
  ["new session", "/tasks/t1/new-session"],
])(
  "opens the page of %s, without giving the focus back",
  async (query, path) => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const { field, pathname } = await renderMenu({
      tasks: TASKS,
      onScreen: { taskId: "t1", sessionId: "s1" },
      opener,
    });
    type(field, query);

    fireEvent.keyDown(field, { key: "Enter" });

    await vi.waitFor(() => {
      expect(pathname()).toBe(path);
    });
    expect(opener).not.toHaveFocus();
    opener.remove();
  },
);

it("offers the flow of the task on screen in its own group before Go to, and opens its graph", async () => {
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        taskId: "t1",
        runId: "run-1",
        flowName: "ship",
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 0,
        stepCount: 3,
        steps: [
          {
            seq: 0,
            stepId: "plan",
            round: 0,
            looped: false,
            earlierSessionIds: [],
            status: "running",
            target: { kind: "session", sessionId: "s1" },
            item: null,
          },
        ],
      },
    ],
  });
  const { href } = await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: null },
  });

  const group = await screen.findByRole("group", { name: "Flow · /ship" });
  expectGroups([
    "Flow · /ship",
    "Go to",
    "Create",
    "Rate limiting on the public API",
  ]);
  expect(groupRows("Flow · /ship")).toEqual(["Open flow graph"]);

  fireEvent.click(within(group).getByRole("option"));

  await vi.waitFor(() => {
    expect(href()).toBe("/tasks/t1?rename=false&graph=true");
  });
});

it("leaves the flow group out for a task without a flow", async () => {
  host.taskRuns.mockResolvedValue({ runs: [] });
  await renderMenu({
    tasks: TASKS,
    onScreen: { taskId: "t1", sessionId: null },
  });

  await vi.waitFor(() => {
    expect(host.taskRuns).toHaveBeenCalled();
  });
  expect(
    screen.queryByRole("group", { name: /^Flow/u }),
  ).not.toBeInTheDocument();
});

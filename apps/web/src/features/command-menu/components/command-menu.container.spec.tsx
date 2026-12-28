import type { Task } from "@repo/sdk";
import { SHORTCUT_MESSAGE } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import { seedCurrentConnection } from "~/__tests__/current-connection";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { Button } from "~/components/ui/button";
import { CommandMenuContainer } from "~/features/command-menu/command-menu.container";
import {
  sessionsSource,
  tasksSource,
} from "~/features/command-menu/lib/sources";
import { documentListQuery, taskListQuery } from "~/lib/host-queries";
import { search } from "~/lib/match";
import type { RowContext } from "~/lib/row-actions";

const TASK: Task = {
  id: "t1",
  title: "Rate limiting on the public API",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: ["s1", "s2"].map((id) => ({
    id,
    title: `Session ${id}`,
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-01T09:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  })),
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

const ROW_CONTEXT: RowContext = {
  agentLaunchBlocks: { any: null, of: () => null },
  shownSessionId: null,
  statusOf: (listed) => listed.status,
  unreadCommentsOf: () => 0,
  surface: "command-menu",
  openIn: null,
};

type Home = {
  tasks?: Task[];
  seed?: (queryClient: QueryClient) => void;
};

const CLOSING = '[data-slot="command-menu"][data-state="closed"]';

beforeAll(async () => {
  await import("~/features/command-menu/components/command-menu");
});

const scrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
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

function sendCommandK(): void {
  window.dispatchEvent(
    new MessageEvent("message", {
      source: window,
      data: {
        type: SHORTCUT_MESSAGE,
        shortcut: { id: "command-menu", index: 0 },
      },
    }),
  );
}

function pressCommandK(): void {
  act(sendCommandK);
}

function workOn(tasks: readonly Task[]): number {
  const context = {
    tasks,
    archived: null,
    onScreen: null,
    recent: [],
    rowContext: ROW_CONTEXT,
    shownDocument: null,
    spaces: { organisations: [], current: null, insightsOf: null },
    flow: null,
    keymap: null,
    flows: [],
    tools: null,
    flowConversations: [],
    toolConversations: [],
  };
  return (
    search(tasksSource(context), "rate").work +
    search(sessionsSource(context), "rate").work
  );
}

async function renderHome(
  at = "/",
  { tasks = [TASK], seed = () => undefined }: Home = {},
) {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <Button>Where I was</Button>
        <CommandMenuContainer />
        <Outlet />
      </>
    ),
  });
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <p>Home page</p>,
  });
  const settings = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: () => <p>Settings page</p>,
  });
  const archived = createRoute({
    getParentRoute: () => rootRoute,
    path: "/archived",
    component: () => <p>Archived page</p>,
  });
  const insights = createRoute({
    getParentRoute: () => rootRoute,
    path: "/insights",
    component: () => <p>Insights page</p>,
  });
  const session = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId/sessions/$sessionId",
    component: () => <p>Session page</p>,
  });
  const memberTask = createRoute({
    getParentRoute: () => rootRoute,
    path: "/board/tasks/$taskId",
    staticData: { memberTask: true },
    component: () => <p>Member task page</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      home,
      settings,
      archived,
      insights,
      session,
      memberTask,
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  const queryClient = new QueryClient();
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks,
    flowConversations: [],
    toolConversations: [],
  });
  seed(queryClient);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const opener = await screen.findByRole("button", { name: "Where I was" });
  act(() => {
    opener.focus();
  });
  return { opener, pathname: () => router.state.location.pathname };
}

it("opens on ⌘K with the focus in its field, and closes on ⌘K", async () => {
  const { opener } = await renderHome();

  pressCommandK();

  const menu = await screen.findByRole("dialog", { name: "Command menu" });
  expect(screen.getByRole("combobox")).toHaveFocus();
  expect(menu).toHaveAttribute("data-slot", "command-menu");

  pressCommandK();

  expect(
    screen.queryByRole("dialog", { name: "Command menu" }),
  ).not.toBeInTheDocument();
  await waitFor(() => {
    expect(opener).toHaveFocus();
  });
});

it("has the focus in its field as soon as ⌘K is handled, so the keys typed right after reach it", async () => {
  await renderHome();
  pressCommandK();
  await screen.findByRole("dialog", { name: "Command menu" });
  pressCommandK();

  sendCommandK();

  expect(screen.getByRole("combobox")).toHaveFocus();
});

it("gives the focus back to what had it when Escape closes the menu", async () => {
  const { opener } = await renderHome();
  pressCommandK();
  await screen.findByRole("dialog", { name: "Command menu" });

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });

  expect(
    screen.queryByRole("dialog", { name: "Command menu" }),
  ).not.toBeInTheDocument();
  await waitFor(() => {
    expect(opener).toHaveFocus();
  });
});

it("opens with an empty field each time", async () => {
  await renderHome();
  pressCommandK();
  await screen.findByRole("dialog", { name: "Command menu" });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzgl" } });
  pressCommandK();

  pressCommandK();

  expect(await screen.findByRole("combobox")).toHaveValue("");
});

it("opens again with the focus in an empty field on a ⌘K pressed while it is still closing", async () => {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const style = computed(element);
    return new Proxy(style, {
      get: (target, key) => {
        if (key === "animationName" && element.matches(CLOSING)) {
          return "closing";
        }
        const value: unknown = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  });
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const { opener } = await renderHome();
  pressCommandK();
  await screen.findByRole("dialog", { name: "Command menu" });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzgl" } });
  pressCommandK();
  act(() => {
    opener.focus();
  });
  expect(screen.getByRole("combobox")).not.toHaveFocus();

  pressCommandK();
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  });

  expect(screen.getByRole("combobox")).toHaveFocus();
  expect(screen.getByRole("combobox")).toHaveValue("");
});

it("leaves the focus to the page it opens", async () => {
  const { opener, pathname } = await renderHome();
  pressCommandK();
  await screen.findByRole("dialog", { name: "Command menu" });
  await screen.findByRole("group", { name: "Go to" });

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

  expect(await screen.findByText("Archived page")).toBeInTheDocument();
  expect(pathname()).toBe("/archived");
  expect(
    screen.queryByRole("dialog", { name: "Command menu" }),
  ).not.toBeInTheDocument();
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  });
  expect(opener).not.toHaveFocus();
});

it("gives the focus back when the page chosen is the one on screen", async () => {
  const { opener, pathname } = await renderHome("/archived");
  pressCommandK();
  await screen.findByRole("dialog", { name: "Command menu" });
  await screen.findByRole("group", { name: "Go to" });

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

  expect(
    screen.queryByRole("dialog", { name: "Command menu" }),
  ).not.toBeInTheDocument();
  await waitFor(() => {
    expect(opener).toHaveFocus();
  });
  expect(pathname()).toBe("/archived");
});

it("leaves the place on screen out of Recent", async () => {
  localStorage.setItem(
    "verdikt:recent-places",
    JSON.stringify([
      { taskId: "t1", sessionId: "s1" },
      { taskId: "t1", sessionId: "s2" },
    ]),
  );
  await renderHome("/tasks/t1/sessions/s1");

  pressCommandK();

  const recent = await screen.findByRole("group", { name: "Recent" });
  expect(
    within(recent)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["Session s2Rate limiting on the public API"]);
});

it("acts on no task of mine on a member's task, whatever its id", async () => {
  await renderHome(`/board/tasks/${TASK.id}`);

  pressCommandK();
  await screen.findByRole("group", { name: "Go to" });

  expect(
    screen.queryByRole("group", { name: TASK.title }),
  ).not.toBeInTheDocument();
});

it("indexes the cached task list once the page is idle, before the first ⌘K", async () => {
  const cached = [structuredClone(TASK)];
  const cold = [structuredClone(TASK)];
  const built = workOn(cold);
  const searched = workOn(cold);
  const idle = {
    requestIdleCallback: window.requestIdleCallback,
    cancelIdleCallback: window.cancelIdleCallback,
  };
  window.requestIdleCallback = (run) => window.setTimeout(run, 0);
  window.cancelIdleCallback = (handle) => {
    window.clearTimeout(handle);
  };
  onTestFinished(() => {
    Object.assign(window, idle);
  });
  await renderHome("/", { tasks: cached });

  await act(async () => {
    await import("~/features/command-menu/lib/commands");
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  });

  expect(searched).toBeLessThan(built);
  expect(workOn(cached)).toBe(searched);
  expect(
    screen.queryByRole("dialog", { name: "Command menu" }),
  ).not.toBeInTheDocument();
});

const WORKTREE = "/Users/ada/Verdikt Worktrees/rate-limiting";

const IN_WORKTREE: Task = {
  ...TASK,
  worktree: {
    kind: "worktree",
    status: "ready",
    path: WORKTREE,
    failure: null,
  },
};

const CONNECTION = {
  orgId: NORTHWIND_ID,
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "ada@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
  copiesConversations: true,
  deletesConversations: true,
} as const;

const PLAN_DOCUMENT = {
  name: "plan.md",
  path: "notes/plan.md",
  kind: "markdown",
  title: "Plan",
  excerpt: "",
  modifiedAt: "2026-01-01T00:00:00.000Z",
  initialPrompt: false,
  fingerprint: null,
} as const;

function connectedWithPlan(queryClient: QueryClient): void {
  seedCurrentConnection(queryClient, CONNECTION);
  queryClient.setQueryData(documentListQuery(TASK.id).queryKey, {
    variantDocuments: [],
    documents: [PLAN_DOCUMENT],
  });
}

const WITH_PLAN: Home = {
  tasks: [IN_WORKTREE],
  seed: connectedWithPlan,
};

function copyRows(): (string | null)[] {
  return within(screen.getByRole("group", { name: "plan.md" }))
    .getAllByRole("option")
    .map((option) => option.textContent);
}

it("offers no copy of a document while none is shown", async () => {
  await renderHome("/tasks/t1/sessions/s1", WITH_PLAN);

  pressCommandK();
  await screen.findByRole("group", { name: "Go to" });

  expect(screen.queryByText("Copy path")).not.toBeInTheDocument();
  expect(screen.queryByText("Copy link")).not.toBeInTheDocument();
});

it("offers the path and the link of my shared document on screen, and copies the path", async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, "clipboard");
  });
  await renderHome("/tasks/t1/sessions/s1?doc=notes%2Fplan.md", WITH_PLAN);

  pressCommandK();
  await screen.findByRole("group", { name: "plan.md" });

  expect(copyRows()).toEqual(["Copy path", "Copy link"]);
  fireEvent.click(screen.getByRole("option", { name: "Copy path" }));
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(`${WORKTREE}/notes/plan.md`);
  });
});

it("offers the path alone of a document that is not shared, solo or a plain file", async () => {
  await renderHome("/tasks/t1/sessions/s1?doc=src%2Fplan.md", WITH_PLAN);

  pressCommandK();
  await screen.findByRole("group", { name: "plan.md" });

  expect(copyRows()).toEqual(["Copy path"]);
});

it("goes to the Insights of the organisation an admin shows", async () => {
  await renderHome("/", {
    seed: (queryClient) => {
      seedCurrentConnection(queryClient, {
        orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
        organisation: { name: "Northwind" },
        server: {
          origin: "https://verdikt.northwind.dev",
          host: "verdikt.northwind.dev",
        },
        account: { email: "alex@northwind.dev", role: "admin", name: null },
        link: "reachable",
        incompatibility: null,
        copiesConversations: true,
        deletesConversations: true,
      });
    },
  });
  pressCommandK();
  fireEvent.change(await screen.findByRole("combobox"), {
    target: { value: "insights" },
  });

  fireEvent.click(await screen.findByRole("option", { name: /Insights/ }));

  expect(await screen.findByText("Insights page")).toBeInTheDocument();
});

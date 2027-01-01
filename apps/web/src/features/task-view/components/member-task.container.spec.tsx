import type {
  ActivityFlow,
  MemberDocument,
  MemberTaskView,
  TaskActivity,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { MemberTaskContainer } from "~/features/task-view/member-task.container";
import {
  taskViewSearchMiddlewares,
  validateTaskViewSearch,
} from "~/lib/task-view-search";

type Incompatibility = {
  outdated: "app" | "server";
  version: string;
  neededVersion: string;
};

const host = vi.hoisted(() => ({
  mode: "organisation" as "organisation" | "solo",
  incompatibility: null as Incompatibility | null,
  foundAgent: { installation: { path: "/usr/local/bin/claude" } } as unknown,
  changeChoices: vi.fn<(input: unknown) => Promise<null>>(),
  syncState: "idle",
  task: vi.fn<(input: { taskId: string }) => Promise<unknown>>(),
  tasks: [] as unknown[],
  labels: vi.fn<() => Promise<unknown>>(),
  watchTask:
    vi.fn<
      (
        input: { taskId: string; after: number },
        options: { signal?: AbortSignal },
      ) => Promise<AsyncIterable<unknown>>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { NORTHWIND_ID, serverWith, SHOWING_NORTHWIND } =
    await import("~/__tests__/server-state");
  const client = {
    cost: { ofTask: () => new Promise(() => undefined) },
    label: {
      tasks: () => host.labels(),
      used: () => new Promise(() => undefined),
    },
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
    comment: { listUnread: () => new Promise(() => undefined) },
    server: {
      get: () =>
        Promise.resolve(
          serverWith(
            host.mode === "solo"
              ? null
              : {
                  organisation: { name: "Northwind" },
                  incompatibility: host.incompatibility,
                },
          ),
        ),
    },
    sync: {
      mode: () => Promise.resolve({ mode: host.mode }),
      status: () =>
        Promise.resolve({
          orgId: NORTHWIND_ID,
          status: { state: host.syncState },
        }),
    },
    session: { create: () => new Promise(() => undefined) },
    flow: { taskRuns: () => Promise.resolve({ runs: [] }) },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: () => Promise.resolve(host.foundAgent),
    },
    task: {
      list: () =>
        Promise.resolve({
          tasks: host.tasks,
          flowConversations: [],
          toolConversations: [],
        }),
      create: () => Promise.resolve({}),
    },
    deviceStorage: {
      changeChoices: (input: unknown) => host.changeChoices(input),
    },
    team: {
      pickUp: () => new Promise(() => undefined),

      task: (input: { taskId: string }) => host.task(input),
      documentPath: () => Promise.resolve({ path: null }),
      watchTask: (
        input: { taskId: string; after: number },
        options: { signal?: AbortSignal },
      ) => host.watchTask(input, options),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000042";

const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";

let router: ReturnType<typeof createRouter>;

class WideResizeObserver {
  private readonly report: ResizeObserverCallback;

  public constructor(report: ResizeObserverCallback) {
    this.report = report;
  }

  public observe(target: Element): void {
    const entry = { target, contentRect: { width: 712, height: 900 } };
    queueMicrotask(() => {
      this.report([entry as never], this);
    });
  }

  public unobserve(): void {}

  public disconnect(): void {}
}

function memberDocument(
  path: string,
  fields: Partial<MemberDocument> = {},
): MemberDocument {
  return {
    id: `id-${path}`,
    path,
    kind: path.endsWith(".html") ? "html" : "markdown",
    size: 100,
    updatedAt: "2026-11-24T10:00:00.000Z",
    openComments: 0,
    title: null,
    excerpt: null,
    keeping: null,
    ...fields,
  };
}

const VIEW: NonNullable<MemberTaskView> = {
  task: {
    taskId: TASK_ID,
    title: "SSO for the console",
    repoName: "platform",
    repoRemote: null,
    branch: "lea/sso-for-the-console",
    createdAt: "2026-11-20T10:00:00.000Z",
    archivedAt: null,
  },
  member: { id: "lea", name: "Léa Moreau" },
  activity: null,
  documents: [
    memberDocument("plan.md", { title: "Plan", openComments: 4 }),
    memberDocument("task.md", { updatedAt: "2026-11-01T10:00:00.000Z" }),
    memberDocument("research.md", { openComments: 2 }),
  ],
  next: 3,
};

function openTask(path = `/board/tasks/${TASK_ID}`) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header aria-label="Header">
            <HeaderSlot name="title" />
            <HeaderSlot name="actions" />
          </header>
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: () => <Outlet />,
  });
  router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/board",
          component: () => <p>The Board</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/board/tasks/$taskId",
          validateSearch: validateTaskViewSearch,
          search: { middlewares: taskViewSearchMiddlewares },
          component: MemberTaskContainer,
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

async function* pushed(title: string) {
  yield await Promise.resolve({ ...VIEW, task: { ...VIEW.task, title } });
  await new Promise(() => undefined);
}

async function* archivedView() {
  yield await Promise.resolve({
    ...VIEW,
    task: { ...VIEW.task, archivedAt: "2026-11-25T10:00:00.000Z" },
  });
  await new Promise(() => undefined);
}

function header(): HTMLElement {
  return screen.getByRole("banner", { name: "Header" });
}

beforeEach(() => {
  host.mode = "organisation";
  host.incompatibility = null;
  host.foundAgent = { installation: { path: "/usr/local/bin/claude" } };
  host.changeChoices.mockReset().mockResolvedValue(null);
  host.syncState = "idle";
  host.task.mockReset();
  host.tasks = [];
  host.labels.mockReset().mockReturnValue(new Promise(() => undefined));
  host.task.mockResolvedValue(VIEW);
  host.watchTask.mockReset();
  host.watchTask.mockReturnValue(new Promise(() => undefined));
  vi.stubGlobal("ResizeObserver", WideResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(712);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("shows a member's task read only: owner, title, repository, branch, documents", async () => {
  openTask();

  const main = await screen.findByRole("main", { name: "Léa Moreau's task" });
  expect(
    within(main).getByRole("heading", {
      level: 1,
      name: "SSO for the console",
    }),
  ).toBeInTheDocument();
  expect(within(main).getByText("Read only")).toBeInTheDocument();
  expect(within(main).getByText("platform")).toBeInTheDocument();
  expect(within(main).getByText("lea/sso-for-the-console")).toBeInTheDocument();
  const documents = await within(main).findByRole("list", {
    name: "Documents",
  });
  expect(
    within(documents)
      .getAllByRole("listitem")
      .map((item) => within(item).getByRole("link").textContent),
  ).toEqual([
    expect.stringContaining("plan.md"),
    expect.stringContaining("research.md"),
    expect.stringContaining("task.md"),
  ]);
  expect(
    within(main).getByRole("img", { name: "6 open comments" }),
  ).toBeInTheDocument();
});

it("offers no rename, no menu and no Open in: its only action starts a session of mine", async () => {
  openTask();

  const main = await screen.findByRole("main", { name: "Léa Moreau's task" });
  const sessions = await within(main).findByRole("region", {
    name: "Sessions",
  });
  expect(
    within(sessions).getByRole("link", { name: "New standalone session" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
  expect(sessions).toHaveTextContent(
    "Runs on your machine, in your own worktree. The agent can read Léa's documents.",
  );
  expect(within(main).queryByRole("button")).not.toBeInTheDocument();
  expect(within(header()).queryByRole("button")).not.toBeInTheDocument();
  expect(main).not.toHaveTextContent(/pick(ed)? up/iu);
});

it("shows the labels of a member's task, with none to add, change or remove", async () => {
  host.labels.mockResolvedValue({
    tasks: [
      {
        taskId: TASK_ID,
        editable: false,
        labels: [
          { key: "client", value: "acme", origin: "hand", by: "Léa Moreau" },
        ],
      },
    ],
  });
  openTask();

  const main = await screen.findByRole("main", { name: "Léa Moreau's task" });
  const labels = await within(main).findByRole("group", { name: "Labels" });
  expect(
    within(labels).getByTitle("client=acme, set by Léa Moreau"),
  ).toBeVisible();
  expect(within(main).queryByRole("button")).not.toBeInTheDocument();
  expect(within(main).queryByText("Add a label")).not.toBeInTheDocument();
});

const SHIP: ActivityFlow = {
  name: "ship",
  personal: false,
  status: "running",
  step: "implement",
  round: 0,
  index: 3,
  count: 8,
  paused: false,
};

function doing(activity: Partial<TaskActivity>): void {
  host.task.mockResolvedValue({
    ...VIEW,
    activity: {
      flow: null,
      sessions: 0,
      working: 0,
      needsInput: 0,
      failed: 0,
      unread: 0,
      ...activity,
    },
  });
}

it("shows the flow of the member, its step, its state and the number of sessions", async () => {
  doing({ flow: SHIP, sessions: 2, working: 1 });
  openTask();

  const activity = await screen.findByRole("region", { name: "Activity" });
  expect(activity).toHaveTextContent(
    "/shipimplement · step 4 of 82 sessions · 1 working",
  );
  expect(
    within(activity).getByRole("img", { name: "Working" }),
  ).toBeInTheDocument();
  expect(within(activity).getAllByTestId("run-segment")).toHaveLength(8);
});

it.each<[string, ActivityFlow, string]>([
  ["failed", { ...SHIP, status: "failed" }, "implement failed · step 4 of 8"],
  [
    "waiting",
    { ...SHIP, status: "waiting" },
    "implement · waiting · step 4 of 8",
  ],
  ["done", { ...SHIP, status: "success", step: null, index: 8 }, "Done"],
  [
    "suspended",
    { ...SHIP, status: "suspended" },
    "implement · waiting · step 4 of 8",
  ],
])("says a flow of the member is %s", async (_state, flow, text) => {
  doing({ flow });
  openTask();

  expect(
    await screen.findByRole("region", { name: "Activity" }),
  ).toHaveTextContent(`/ship${text}`);
});

it("says a personal flow of the member without its name", async () => {
  doing({ flow: { ...SHIP, name: null, personal: true, step: null } });
  openTask();

  const activity = await screen.findByRole("region", { name: "Activity" });
  expect(activity).toHaveTextContent("A personal flowstep 4 of 8");
});

it("shows the sessions alone for a task that runs no flow", async () => {
  doing({ sessions: 1 });
  openTask();

  expect(
    await screen.findByRole("region", { name: "Activity" }),
  ).toHaveTextContent(/^1 session$/u);
});

it("shows no activity while the task does nothing", async () => {
  doing({});
  openTask();
  await screen.findByRole("main", { name: "Léa Moreau's task" });
  expect(
    screen.queryByRole("region", { name: "Activity" }),
  ).not.toBeInTheDocument();
});

it("lists my sessions on the task, and names the repository they run in", async () => {
  host.tasks = [
    {
      id: TASK_ID,
      title: "SSO for the console",
      orgId: null,
      pinned: false,
      pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
      sessions: [
        {
          id: SESSION_ID,
          title: "Review the plan",
          status: "idle",
          markedUnread: false,
          state: "on",
          lastActiveAt: "2026-11-24T10:00:00.000Z",
          conversationMissing: false,
          agent: "claude",
        },
      ],
      repoName: "lab-playground",
      branch: null,
      worktree: {
        kind: "worktree",
        status: "ready",
        path: "/w",
        failure: null,
      },
      state: "on",
    },
  ];
  openTask();

  const sessions = await screen.findByRole("region", { name: "Sessions" });
  expect(
    await within(sessions).findByRole("link", { name: /Review the plan/u }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/sessions/${SESSION_ID}`);
  expect(screen.getByText("lab-playground")).toBeInTheDocument();
  expect(screen.queryByText("platform")).not.toBeInTheDocument();
});

it("keeps New standalone session without Claude Code, disabled, and says why on hover", async () => {
  host.foundAgent = { installation: null };
  openTask();

  const start = await screen.findByRole("button", {
    name: "New standalone session",
  });
  expect(start).toHaveAttribute("aria-disabled", "true");
  fireEvent.focus(start);
  expect(
    await screen.findByRole("tooltip", {
      name: "Needs a coding agent, and none is installed on this device.",
    }),
  ).toBeInTheDocument();
});

it("leads back to the Board from the breadcrumb, with the member and the title", async () => {
  openTask();
  await screen.findByRole("main", { name: "Léa Moreau's task" });

  const breadcrumb = await within(header()).findByRole("navigation", {
    name: "Breadcrumb",
  });
  expect(breadcrumb).toHaveTextContent("Board/Léa Moreau/SSO for the console");
  fireEvent.click(within(breadcrumb).getByRole("link", { name: "Board" }));
  expect(await screen.findByText("The Board")).toBeInTheDocument();
});

it("switches the documents between grid and list on its own route", async () => {
  openTask();

  const layout = await screen.findByRole("group", { name: "Layout" });
  expect(within(layout).getByRole("link", { name: "List" })).toHaveAttribute(
    "href",
    `/board/tasks/${TASK_ID}?view=list`,
  );
  fireEvent.click(within(layout).getByRole("link", { name: "List" }));
  await vi.waitFor(() => {
    expect(router.state.location.search).toEqual({ view: "list" });
  });
});

it("follows the task, and shows a newer view the host pushes", async () => {
  host.watchTask.mockResolvedValueOnce(pushed("SSO for every console"));
  openTask();

  expect(
    await screen.findByRole("heading", {
      level: 1,
      name: "SSO for every console",
    }),
  ).toBeInTheDocument();
  expect(host.watchTask.mock.calls[0]?.[0]).toEqual({
    taskId: TASK_ID,
    after: 0,
  });
});

it("says the member archived the task while it is open, keeps its documents and starts nothing from it", async () => {
  host.watchTask.mockResolvedValueOnce(archivedView());
  openTask();

  expect(await screen.findByText("Archived")).toBeInTheDocument();
  expect(
    screen.getByText(
      "Léa archived this task. Its documents stay readable here for 30 days.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Documents" })).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "New standalone session" }),
  ).not.toBeInTheDocument();
});

it("renders not found for a task that is not a member's", async () => {
  host.task.mockResolvedValue(null);
  openTask();

  expect(await screen.findByText("Page not found")).toBeInTheDocument();
});

it("renders not found in solo, and follows nothing", async () => {
  host.mode = "solo";
  openTask();

  expect(await screen.findByText("Page not found")).toBeInTheDocument();
  expect(host.watchTask).not.toHaveBeenCalled();
});

it("says the member's task is paused when this app is too old, keeps the breadcrumb, and follows nothing", async () => {
  host.incompatibility = {
    outdated: "app",
    version: "1.0.0",
    neededVersion: "2.0.0",
  };
  openTask();

  expect(await screen.findByText("Léa's task is paused")).toBeInTheDocument();
  expect(
    screen.getByText(/Your colleagues' documents come from the server/u),
  ).toBeInTheDocument();
  expect(
    within(header()).getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("Board/Léa Moreau/SSO for the console");
  expect(
    screen.queryByRole("list", { name: "Documents" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "New standalone session" }),
  ).not.toBeInTheDocument();
  expect(host.watchTask).not.toHaveBeenCalled();
});

it("says the member's task is paused when the server is too old", async () => {
  host.incompatibility = {
    outdated: "server",
    version: "1.0.0",
    neededVersion: "2.0.0",
  };
  openTask();

  expect(await screen.findByText("Léa's task is paused")).toBeInTheDocument();
  expect(
    screen.getByText(/that server is too old for this Verdikt/u),
  ).toBeInTheDocument();
});

it("says the page could not load when the task cannot be read", async () => {
  host.task.mockRejectedValue(new Error("gone"));
  openTask();

  expect(
    await screen.findByText("This page could not load"),
  ).toBeInTheDocument();
});

const HERE = {
  isAway: false,
  isLoading: false,
  keptUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  isPinned: false,
};

function holding(archivedAt: string | null = null): void {
  host.task.mockResolvedValue({
    ...VIEW,
    task: { ...VIEW.task, archivedAt },
    documents: [
      memberDocument("away.md", {
        size: 14_000_000,
        keeping: { ...HERE, isAway: true },
      }),
      memberDocument("coming.md", {
        keeping: { ...HERE, isAway: true, isLoading: true },
      }),
      memberDocument("here.md", { keeping: HERE }),
      memberDocument("pinned.md", { keeping: { ...HERE, isPinned: true } }),
    ],
  });
}

it.each(["grid", "list"])(
  "says where each document is, in the %s",
  async (view) => {
    holding();
    openTask(`/board/tasks/${TASK_ID}?view=${view}`);

    const documents = await screen.findByRole("list", { name: "Documents" });
    const texts = within(documents)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(texts).toEqual([
      expect.stringMatching(/away\.md.*On the server.*14 MB/u),
      expect.stringMatching(/coming\.md.*Downloading…/u),
      expect.stringMatching(/here\.md.*Here for 7 days/u),
      expect.stringMatching(/pinned\.md.*Always kept on this Mac/u),
    ]);
  },
);

it("always keeps the task, so the documents added later too, and takes it back when it could not be saved", async () => {
  holding();
  const refusal = Promise.withResolvers<null>();
  host.changeChoices.mockReturnValue(refusal.promise);
  openTask();

  fireEvent.click(
    await screen.findByRole("button", { name: "Always keep on this Mac" }),
  );

  expect(
    await screen.findByRole("button", { name: "Stop always keeping" }),
  ).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(host.changeChoices).toHaveBeenCalledExactlyOnceWith({
      change: {
        type: "pin",
        items: [{ kind: "member-documents", id: `task:${TASK_ID}` }],
      },
    });
  });

  refusal.reject(new Error("no"));
  expect(
    await screen.findByRole("button", { name: "Always keep on this Mac" }),
  ).toBeInTheDocument();
});

it("does not offer to keep the documents of an archived task, but lets go of the ones always kept", async () => {
  holding("2026-11-25T10:00:00.000Z");
  openTask();
  await screen.findByText("On the server", { exact: false });

  expect(
    screen.queryByRole("button", { name: "Always keep on this Mac" }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Stop always keeping" }));
  await vi.waitFor(() => {
    expect(host.changeChoices).toHaveBeenCalledWith({
      change: {
        type: "unpin",
        items: [
          `task:${TASK_ID}`,
          ...["away.md", "coming.md", "here.md", "pinned.md"].map(
            (path) => `id-${path}`,
          ),
        ].map((id) => ({ kind: "member-documents", id })),
      },
    });
  });
});

it("says the server cannot be reached while a document is only there", async () => {
  host.syncState = "offline";
  holding();
  openTask();

  expect(
    await screen.findByText(
      "Can't reach Northwind. What is not on this Mac opens once the server answers.",
      {},
      { timeout: 4000 },
    ),
  ).toBeInTheDocument();
});

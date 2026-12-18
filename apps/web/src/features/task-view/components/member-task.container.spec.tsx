import { ORPCError } from "@orpc/client";
import type { MemberDocument, MemberTaskView } from "@repo/sdk";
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
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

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
  claudeCode: { installation: { path: "/usr/local/bin/claude" } } as unknown,
  task: vi.fn<(input: { taskId: string }) => Promise<unknown>>(),
  tasks: [] as unknown[],
  pickUp: vi.fn<(input: unknown) => Promise<unknown>>(),
  pickUpRepo: vi.fn<(input: { taskId: string }) => Promise<unknown>>(),
  repos: [] as unknown[],
  reposListed: Promise.resolve(),
  addRepo: vi.fn<() => Promise<unknown>>(),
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
  const { serverWith, SHOWING_NORTHWIND } =
    await import("~/__tests__/server-state");
  const client = {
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
    sync: { mode: () => Promise.resolve({ mode: host.mode }) },
    claudeCode: { find: () => Promise.resolve(host.claudeCode) },
    task: {
      list: () => Promise.resolve({ tasks: host.tasks }),
      create: () => Promise.resolve({}),
    },
    repo: {
      list: () => host.reposListed.then(() => ({ repos: host.repos })),
      add: () => host.addRepo(),
    },
    team: {
      pickUp: (input: unknown) => host.pickUp(input),
      pickUpRepo: (input: { taskId: string }) => host.pickUpRepo(input),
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

const REPO_ID = "0190a4c0-0000-7000-8000-0000000000aa";

const ADDED_REPO_ID = "0190a4c0-0000-7000-8000-0000000000bb";

const PLATFORM = {
  id: REPO_ID,
  name: "platform",
  firstName: "platform",
  startingRef: null,
};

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
          path: "/tasks/$taskId",
          component: () => <p>My picked up task</p>,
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
  host.claudeCode = { installation: { path: "/usr/local/bin/claude" } };
  host.task.mockReset();
  host.tasks = [];
  host.pickUp.mockReset();
  host.repos = [PLATFORM];
  host.reposListed = Promise.resolve();
  host.pickUpRepo.mockReset();
  host.pickUpRepo.mockResolvedValue({
    repo: { id: REPO_ID, name: "platform" },
  });
  host.addRepo.mockReset();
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

it("offers no rename, no menu and no Open in: its only control picks the task up", async () => {
  openTask();

  const main = await screen.findByRole("main", { name: "Léa Moreau's task" });
  expect(
    await within(main).findByRole("button", { name: "Pick up in platform" }),
  ).toBeInTheDocument();
  expect(within(main).getAllByRole("button")).toHaveLength(1);
  expect(within(header()).queryByRole("button")).not.toBeInTheDocument();
});

it("picks the task up in the repository of this device that matches it, named on the card's button, then opens it among my tasks", async () => {
  host.pickUp.mockResolvedValue({});
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  expect(card).toHaveTextContent(
    "Makes the same task yours, in a fresh worktree from the default branch. Claude gets Léa's documents as read-only copies, kept up to date.",
  );
  expect(card).toHaveTextContent(
    "You only get the documents: Léa's conversations and code are never shared.",
  );
  fireEvent.click(
    await within(card).findByRole("button", { name: "Pick up in platform" }),
  );

  expect(await screen.findByText("My picked up task")).toBeInTheDocument();
  expect(host.pickUp).toHaveBeenCalledWith({
    taskId: TASK_ID,
    repoId: REPO_ID,
  });
  expect(host.pickUpRepo).toHaveBeenCalledWith({ taskId: TASK_ID });
});

it("waits for the repository before it offers to pick the task up", async () => {
  host.pickUpRepo.mockReturnValue(new Promise(() => undefined));
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  expect(
    await within(card).findByRole("button", { name: "Pick up" }),
  ).toBeDisabled();
});

it("asks for the repository straight away when its own is not on this device, then picks the task up there", async () => {
  host.pickUpRepo.mockResolvedValue({ repo: null });
  host.pickUp.mockResolvedValue({});
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  expect(
    await within(card).findByText(
      "Verdikt found no repository on this device that matches it.",
    ),
  ).toBeInTheDocument();
  expect(
    within(card).queryByRole("button", { name: /^Pick up/u }),
  ).not.toBeInTheDocument();
  const choices = await within(card).findByRole("list", {
    name: "Choose the repository to pick the task up in.",
  });
  fireEvent.click(
    await within(choices).findByRole("button", { name: "platform" }),
  );

  expect(await screen.findByText("My picked up task")).toBeInTheDocument();
  expect(host.pickUp).toHaveBeenLastCalledWith({
    taskId: TASK_ID,
    repoId: REPO_ID,
  });
});

it("still asks for the repository when the one it matched is gone by the time it picks up", async () => {
  host.pickUp
    .mockRejectedValueOnce(
      new ORPCError("TEAM.PICK_UP_REPO_UNKNOWN", {
        message: "TEAM.PICK_UP_REPO_UNKNOWN",
      }),
    )
    .mockResolvedValue({});
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  fireEvent.click(
    await within(card).findByRole("button", { name: "Pick up in platform" }),
  );

  expect(
    await within(card).findByRole("list", {
      name: "Choose the repository to pick the task up in.",
    }),
  ).toBeInTheDocument();
});

it("picks the task up on its own once I add a repository that matches it", async () => {
  host.repos = [];
  host.pickUpRepo
    .mockResolvedValueOnce({ repo: null })
    .mockResolvedValue({ repo: { id: ADDED_REPO_ID, name: "platform" } });
  host.addRepo.mockResolvedValue({
    id: ADDED_REPO_ID,
    name: "platform",
    firstName: "platform",
    startingRef: null,
  });
  host.pickUp.mockResolvedValue({});
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  const choices = await within(card).findByRole("list", {
    name: "Choose the repository to pick the task up in.",
  });
  fireEvent.click(
    within(choices).getByRole("button", { name: "Add a repository…" }),
  );

  expect(await screen.findByText("My picked up task")).toBeInTheDocument();
  expect(host.addRepo).toHaveBeenCalledTimes(1);
  expect(host.pickUp).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    repoId: ADDED_REPO_ID,
  });
});

it("still picks the task up when the card names the added repository before the repository list comes back", async () => {
  host.repos = [];
  host.pickUpRepo
    .mockResolvedValueOnce({ repo: null })
    .mockResolvedValue({ repo: { id: ADDED_REPO_ID, name: "platform" } });
  const listed = Promise.withResolvers<void>();
  host.addRepo.mockImplementation(() => {
    host.reposListed = listed.promise;
    return Promise.resolve({
      id: ADDED_REPO_ID,
      name: "platform",
      firstName: "platform",
      startingRef: null,
    });
  });
  host.pickUp.mockResolvedValue({});
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  fireEvent.click(
    await within(card).findByRole("button", { name: "Add a repository…" }),
  );
  await within(card).findByRole("button", { name: "Pick up in platform" });
  listed.resolve();

  await waitFor(() => {
    expect(host.pickUp).toHaveBeenCalledExactlyOnceWith({
      taskId: TASK_ID,
      repoId: ADDED_REPO_ID,
    });
  });
});

it("keeps asking when the repository I add does not match the task, and lists it to choose", async () => {
  host.repos = [];
  host.pickUpRepo.mockResolvedValue({ repo: null });
  host.addRepo.mockImplementation(() => {
    host.repos = [
      {
        id: ADDED_REPO_ID,
        name: "other",
        firstName: "other",
        startingRef: null,
      },
    ];
    return Promise.resolve(host.repos[0]);
  });
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  fireEvent.click(
    await within(card).findByRole("button", { name: "Add a repository…" }),
  );

  expect(
    await within(card).findByRole("button", { name: "other" }),
  ).toBeInTheDocument();
  expect(host.pickUp).not.toHaveBeenCalled();
});

it("gives the command to clone the task's repository when it is not on this device", async () => {
  host.pickUpRepo.mockResolvedValue({ repo: null });
  host.task.mockResolvedValue({
    ...VIEW,
    task: { ...VIEW.task, repoRemote: "github.com/northwind/platform" },
  });
  const writeText = vi.fn<(text: string) => Promise<void>>(() =>
    Promise.resolve(),
  );
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  expect(
    await within(card).findByText(
      "git clone https://github.com/northwind/platform",
    ),
  ).toBeInTheDocument();
  fireEvent.click(
    within(card).getByRole("button", { name: "Copy the clone command" }),
  );

  await vi.waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(
      "git clone https://github.com/northwind/platform",
    );
  });
});

it("gives no clone command for a task whose repository has no remote", async () => {
  host.pickUpRepo.mockResolvedValue({ repo: null });
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  await within(card).findByRole("button", { name: "Add a repository…" });
  expect(
    within(card).queryByRole("button", { name: "Copy the clone command" }),
  ).not.toBeInTheDocument();
});

it("opens the task instead once I picked it up", async () => {
  host.tasks = [
    {
      id: TASK_ID,
      title: "SSO for the console",
      pinned: false,
      pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
      sessions: [],
      repoName: "platform",
      branch: null,
      worktree: { status: "ready", path: "/w", failure: null },
      state: "on",
    },
  ];
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  expect(
    await within(card).findByRole("link", { name: "Open the task" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}`);
  expect(within(card).queryByRole("button")).not.toBeInTheDocument();
});

it("keeps the button without Claude Code, disabled, and says why on hover", async () => {
  host.claudeCode = { installation: null };
  openTask();

  const card = await screen.findByRole("region", {
    name: "Pick up Léa's task",
  });
  await vi.waitFor(() => {
    expect(
      within(card).getByRole("button", { name: "Pick up" }),
    ).toHaveAttribute("aria-disabled", "true");
  });
  const start = within(card).getByRole("button", { name: "Pick up" });
  fireEvent.focus(start);
  expect(
    await screen.findByRole("tooltip", {
      name: "Needs Claude Code, which is not installed on this device.",
    }),
  ).toBeInTheDocument();
  expect(host.pickUp).not.toHaveBeenCalled();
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
    screen.queryByRole("button", { name: "Pick up" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Pick up Léa's task")).not.toBeInTheDocument();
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
    screen.queryByRole("button", { name: "Pick up" }),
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

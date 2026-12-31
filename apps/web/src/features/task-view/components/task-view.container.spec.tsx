import type {
  FoundAgent,
  Document,
  DocumentList,
  FlowRun,
  MemberDocument,
  MemberTaskView,
  OpenInOpened,
  OpenCommentCounts,
  ScriptRun,
  Task,
  TaskList,
  TaskRun,
  TaskRuns,
  UnreadComments,
  WorktreePresence,
} from "@repo/sdk";
import type { ArchivedTaskRead } from "@repo/sdk/archive";
import type { ShortcutFired } from "@repo/sdk/electron-bridge";
import type { LeftConflictRead } from "@repo/sdk/variant";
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
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import { ARCHIVED_TASK } from "~/__tests__/archived-pages";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { TaskViewContainer } from "~/features/task-view/task-view.container";
import { useTaskRunningActions } from "~/hooks/use-task-running";
import { readDocumentView } from "~/lib/document-view-storage";
import { scriptRunQuery, taskListQuery } from "~/lib/host-queries";
import {
  taskViewSearchMiddlewares,
  validateTaskViewSearch,
} from "~/lib/task-view-search";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<TaskList>>(),
  archivedTask: vi.fn<(input: unknown) => Promise<ArchivedTaskRead>>(),
  rename: vi.fn<(input: unknown) => Promise<null>>(),
  turn: vi.fn<(input: unknown) => Promise<null>>(),
  retryWorktree: vi.fn<(input: unknown) => Promise<null>>(),
  find: vi.fn<() => Promise<FoundAgent>>(),
  documents: vi.fn<(input: unknown) => Promise<DocumentList>>(),
  openTask: vi.fn<(input: unknown) => Promise<OpenInOpened>>(),
  countOpen: vi.fn<(input: unknown) => Promise<OpenCommentCounts>>(),
  listUnread: vi.fn<() => Promise<UnreadComments>>(),
  memberTask: vi.fn<(input: unknown) => Promise<MemberTaskView>>(),
  leftConflict: vi.fn<(input: unknown) => Promise<LeftConflictRead>>(),
  taskRuns: vi.fn<(input: unknown) => Promise<TaskRuns>>(),
  flowRun: vi.fn<(input: unknown) => Promise<FlowRun>>(),
  nextStep: vi.fn<(input: unknown) => Promise<FlowRun>>(),
  presence: vi.fn<(input: unknown) => Promise<WorktreePresence>>(),
  shortcuts: new Set<(fired: ShortcutFired) => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { serverWith, SHOWING_NORTHWIND } =
    await import("~/__tests__/server-state");
  return fakeHost(
    {
      preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
      archive: { task: (input) => host.archivedTask(input) },
      task: {
        list: () => host.list(),
        rename: (input) => host.rename(input),
        turn: (input) => host.turn(input),
        retryWorktree: (input) => host.retryWorktree(input),
        worktreePresence: (input) => host.presence(input),
      },
      agentProvider: { find: () => host.find() },
      server: {
        get: () =>
          Promise.resolve(
            serverWith({
              organisation: { name: "Northwind" },
              server: {
                origin: "https://verdikt.northwind.dev",
                host: "verdikt.northwind.dev",
              },
              account: {
                email: "alex@northwind.dev",
                role: "member",
                name: "Alex",
              },
              link: "reachable",
              incompatibility: null,
              copiesConversations: null,
              deletesConversations: null,
              membersReadInsights: null,
            }),
          ),
      },
      team: { task: (input) => host.memberTask(input) },
      comment: {
        countOpen: (input) => host.countOpen(input),
        listUnread: () => host.listUnread(),
      },
      flow: {
        taskRuns: (input) => host.taskRuns(input),
        run: (input) => host.flowRun(input),
        next: (input) => host.nextStep(input),
      },
      variant: { leftConflict: (input) => host.leftConflict(input) },
      document: {
        sharing: () => Promise.resolve({ items: [] }),
        list: (input) => host.documents(input),
      },
      openIn: {
        list: () =>
          Promise.resolve({
            items: [
              { id: "zed", kind: "editor", name: "Zed", hidden: false },
              { id: "finder", kind: "finder", name: "Finder", hidden: false },
            ],
            detected: true,
          }),
        openTask: (input) => host.openTask(input),
      },
    },
    {
      onShortcut: (listener: (fired: ShortcutFired) => void) => {
        host.shortcuts.add(listener);
        return () => {
          host.shortcuts.delete(listener);
        };
      },
    },
  );
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const BRANCH = "ada/fix-the-login";

const READY: Task["worktree"] = {
  kind: "worktree",
  status: "ready",
  path: "/Users/me/Verdikt/worktrees/platform/fix-the-login",
  failure: null,
};

const clipboard = { writeText: vi.fn<(text: string) => Promise<void>>() };

const VIEW_PATH = `/tasks/${TASK_ID}`;

type OpenViewOptions = { path?: string; question?: React.ReactNode };

const PROMPT: Document = {
  name: "task.md",
  path: ".verdikt/tasks/fix-the-login/task.md",
  kind: "markdown",
  title: "task.md",
  excerpt: "Fix the login on Safari.",
  modifiedAt: "2026-11-15T09:00:00.000Z",
  initialPrompt: true,
  fingerprint: null,
};

const PLAN: Document = {
  name: "plan.md",
  path: ".verdikt/tasks/fix-the-login/plan.md",
  kind: "markdown",
  title: "The plan",
  excerpt: "Reproduce it first.",
  modifiedAt: "2026-11-15T10:00:00.000Z",
  initialPrompt: false,
  fingerprint: null,
};

class WideResizeObserver {
  private readonly report: ResizeObserverCallback;

  public constructor(report: ResizeObserverCallback) {
    this.report = report;
  }

  public observe(target: Element): void {
    const entry = {
      target,
      contentRect: { width: 712, height: 900 },
    };
    queueMicrotask(() => {
      this.report([entry as never], this);
    });
  }

  public unobserve(): void {}

  public disconnect(): void {}
}

function task(worktree: Task["worktree"], overrides: Partial<Task> = {}): Task {
  return {
    id: TASK_ID,
    title: "Fix the login",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: worktree.status === "ready" ? BRANCH : null,
    worktree,
    state: "on",
    ...overrides,
  };
}

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", WideResizeObserver);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  localStorage.clear();
  host.openTask.mockReset();
  host.archivedTask.mockReset().mockResolvedValue(null);
  host.list.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.rename.mockReset();
  host.turn.mockReset();
  host.find.mockReset();
  host.find.mockResolvedValue({
    installation: {
      path: "/usr/local/bin/claude",
      version: "2.1.0",
    },
  });
  host.documents.mockReset();
  host.documents.mockReturnValue(new Promise(() => undefined));
  host.countOpen.mockReset();
  host.countOpen.mockResolvedValue({ counts: [] });
  host.listUnread.mockReset();
  host.listUnread.mockResolvedValue({ threads: [] });
  host.memberTask.mockReset();
  host.memberTask.mockReturnValue(new Promise(() => undefined));
  host.leftConflict.mockReset();
  host.leftConflict.mockResolvedValue(null);
  host.taskRuns.mockReset();
  host.taskRuns.mockResolvedValue({ runs: [] });
  host.flowRun.mockReset();
  host.flowRun.mockReturnValue(new Promise(() => undefined));
  host.nextStep.mockReset();
  host.nextStep.mockReturnValue(new Promise(() => undefined));
  host.presence.mockReset();
  host.presence.mockReturnValue(new Promise(() => undefined));
  host.shortcuts.clear();
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(712);
  clipboard.writeText.mockReset();
  clipboard.writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: clipboard,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

type ViewRouter = ReturnType<typeof createRouter>;

let router: ViewRouter;

function openView(
  list: TaskList | null,
  { path = VIEW_PATH, question = null }: OpenViewOptions = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (list !== null) {
    queryClient.setQueryData(taskListQuery().queryKey, list);
  }
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="title" />
            <HeaderSlot name="actions" />
          </header>
          <Outlet />
          <ToasterMount />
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
          path: "/tasks/$taskId/",
          validateSearch: validateTaskViewSearch,
          search: { middlewares: taskViewSearchMiddlewares },
          component: () => <TaskViewContainer question={question} />,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/work",
          component: () => <p>Work route</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/archived/tasks/$archivedTaskId",
          component: () => <p>Archived task route</p>,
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
  return queryClient;
}

function titleHeading(): Promise<HTMLElement> {
  return screen.findByRole("heading", { level: 1 });
}

async function openMenu(): Promise<HTMLElement> {
  const trigger = await screen.findByRole("button", { name: "More actions" });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return screen.findByRole("menu");
}

it("puts Open in before More actions in the header, and opens the task in the chosen item", async () => {
  host.openTask.mockResolvedValue({
    shown: "~/Verdikt/worktrees/platform/fix-the-login",
  });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const banner = await screen.findByRole("banner");
  const openIn = await within(banner).findByRole("button", {
    name: /Open in/u,
  });
  const more = within(banner).getByRole("button", { name: "More actions" });
  expect(
    openIn.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.pointerDown(openIn, { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: /Finder/u }));

  await vi.waitFor(() => {
    expect(host.openTask).toHaveBeenCalledOnce();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(screen.queryByText("Opened in Finder")).not.toBeInTheDocument();
  expect(host.openTask).toHaveBeenCalledWith({
    taskId: TASK_ID,
    itemId: "finder",
  });
});

it("heads the view with the repo and the title, and shows the repo and the branch", async () => {
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await titleHeading()).toHaveTextContent("Fix the login");
  expect(
    screen.getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("platform/Fix the login");
  const view = screen.getByRole("main", { name: "Task" });
  expect(view).toHaveTextContent("Repository platform");
  expect(view).toHaveTextContent(`Branch ${BRANCH}`);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("shows no flow line for a task no flow ran on", async () => {
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await titleHeading();
  expect(host.taskRuns).toHaveBeenCalledWith({ taskIds: [TASK_ID] });
  expect(
    screen.queryByRole("region", { name: "Flow run" }),
  ).not.toBeInTheDocument();
});

it("says which file of the task still has a conflict", async () => {
  host.leftConflict.mockResolvedValue({ files: ["prix.ts"], restorable: true });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("prix.ts still has a conflict"),
  ).toBeInTheDocument();
  expect(host.leftConflict).toHaveBeenCalledWith({ taskId: TASK_ID });
});

it("shows the last run of the task as a folded line", async () => {
  const run: TaskRun = {
    agent: "claude",
    taskId: TASK_ID,
    runId: "run-2",
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 2,
    outputs: [],
    steps: [],
  };
  host.taskRuns.mockResolvedValue({
    runs: [{ ...run, runId: "run-1", flowName: "old" }, run],
  });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const line = await screen.findByRole("region", { name: "Flow run" });
  expect(within(line).getByRole("button", { name: /\/ship/u })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(within(line).queryByText("/old")).not.toBeInTheDocument();
});

it("heads the view with the last run's shown outputs as chips", async () => {
  const output = {
    seq: 3,
    stepId: "open-pr",
    stepIndex: 1,
    refresh: null,
  } as const;
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        agent: "claude",
        taskId: TASK_ID,
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 2,
        outputs: [
          {
            ...output,
            key: "pr_url",
            value: "https://github.com/acme/app/pull/482",
            type: "url",
            show: true,
          },
          {
            ...output,
            key: "notes",
            value: "Ready for review\nsecond line",
            type: "text",
            show: true,
          },
          {
            ...output,
            key: "log",
            value: "out/run.log",
            type: "file",
            show: false,
          },
        ],
        steps: [],
      },
    ],
  });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const outputs = await screen.findByRole("list", { name: "Outputs" });
  expect(
    within(outputs)
      .getAllByRole("listitem")
      .map((chip) => chip.textContent),
  ).toEqual([
    expect.stringContaining("github.com/acme/app/pull/482"),
    expect.stringContaining("Ready for review"),
  ]);
  expect(within(outputs).queryByText(/run\.log/u)).not.toBeInTheDocument();
});

it("keeps the cards of a flow task plain, with no location label, no plan chip and no token count, and lists only its standalone sessions", async () => {
  const flowSession = {
    id: "0190a4c0-0000-7000-9000-000000000001",
    title: "Plan the fix",
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T09:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  } as const;
  const standalone = {
    ...flowSession,
    id: "0190a4c0-0000-7000-9000-000000000002",
    title: "Explore Redis options",
  };
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: [PLAN, PROMPT],
  });
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        agent: "claude",
        taskId: TASK_ID,
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 0,
        stepCount: 2,
        outputs: [],
        steps: [
          {
            agent: "claude",
            workflow: null,
            seq: 0,
            stepId: "plan",
            round: 0,
            looped: false,
            earlierSessionIds: [],
            kept: false,
            variants: null,
            keepFailure: null,
            status: "running",
            target: { kind: "session", sessionId: flowSession.id },
            item: null,
            lane: null,
            workspace: "shared",
            merge: null,
            join: null,
            resolving: null,
            sub: null,
          },
        ],
      },
    ],
  });
  openView({
    tasks: [task(READY, { sessions: [flowSession, standalone] })],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const list = await screen.findByRole("list", { name: "Documents" });
  const cards = await within(list).findAllByRole("listitem");
  expect(cards[0]).toHaveTextContent(/^The planReproduce it first\.plan\.md/u);
  expect(within(cards[0] ?? list).queryByText("plan")).not.toBeInTheDocument();
  expect(cards[0]).not.toHaveTextContent(".verdikt/tasks");
  expect(screen.getByRole("main", { name: "Task" })).not.toHaveTextContent(
    /token/iu,
  );
  const sessions = await screen.findByRole("region", { name: "Sessions" });
  await vi.waitFor(() => {
    expect(sessions).toHaveTextContent("1 session of /ship is in the flow");
  });
  expect(
    within(within(sessions).getByRole("list"))
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual([expect.stringContaining("Explore Redis options")]);
  expect(
    within(sessions).getByRole("link", { name: "New standalone session" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
});

it("speaks of no worktree while the task of a flow that runs in the checkout is made", async () => {
  openView({
    tasks: [
      task({ kind: "checkout", status: "creating", path: null, failure: null }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const view = await screen.findByRole("main", { name: "Task" });
  expect(view).toHaveTextContent("Repository platform");
  expect(view).not.toHaveTextContent("Creating the worktree…");
});

it("says the worktree is being created, with no branch yet", async () => {
  openView({
    tasks: [
      task({ kind: "worktree", status: "creating", path: null, failure: null }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const view = await screen.findByRole("main", { name: "Task" });
  expect(view).toHaveTextContent("Creating the worktree…");
  expect(view).toHaveTextContent("Repository platform");
  expect(view).not.toHaveTextContent("Branch");
});

it("says why the worktree could not be created", async () => {
  openView({
    tasks: [
      task({
        kind: "worktree",
        status: "failed",
        path: null,
        failure: "base-missing",
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The repository has no branch to start the worktree from.",
  );
});

it("tries the worktree again, saying so meanwhile, and shows it once made", async () => {
  const made = Promise.withResolvers<null>();
  host.retryWorktree.mockReturnValue(made.promise);
  openView({
    tasks: [
      task({
        kind: "worktree",
        status: "failed",
        path: null,
        failure: "timed-out",
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));

  const view = screen.getByRole("main", { name: "Task" });
  await vi.waitFor(() => {
    expect(view).toHaveTextContent("Creating the worktree…");
  });
  expect(
    screen.queryByRole("button", { name: "Try again" }),
  ).not.toBeInTheDocument();
  expect(host.retryWorktree).toHaveBeenCalledWith({ taskId: TASK_ID });
  host.list.mockResolvedValue({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  made.resolve(null);
  await vi.waitFor(() => {
    expect(view).not.toHaveTextContent("Creating the worktree…");
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("shows the page is not found for a task it does not know", async () => {
  openView(
    {
      tasks: [task(READY)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    { path: "/tasks/0190a4c0-0000-7000-8000-0000000000ff" },
  );

  expect(await screen.findByText("Page not found")).toBeInTheDocument();
});

it("opens a task that was archived where it is now", async () => {
  host.archivedTask.mockResolvedValue({
    ...ARCHIVED_TASK,
    id: "0190a4c0-0000-7000-8000-0000000000ff",
  });
  openView(
    {
      tasks: [task(READY)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    { path: "/tasks/0190a4c0-0000-7000-8000-0000000000ff" },
  );

  expect(await screen.findByText("Archived task route")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(
    "/archived/tasks/0190a4c0-0000-7000-8000-0000000000ff",
  );
});

it("waits for the tasks, then says when they could not be loaded", async () => {
  host.list.mockRejectedValue(new Error("refused"));

  openView(null);

  expect(
    await screen.findByText("Tasks could not be loaded."),
  ).toBeInTheDocument();
});

it("renames the task at once, in the title and the breadcrumb", async () => {
  host.rename.mockReturnValue(new Promise(() => undefined));
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(
    within(await titleHeading()).getByRole("button", { name: "Fix the login" }),
  );
  const field = screen.getByRole("textbox", { name: "Task title" });
  fireEvent.change(field, { target: { value: "  Fix Safari " } });
  fireEvent.keyDown(field, { key: "Enter" });

  await vi.waitFor(() => {
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Fix Safari",
    );
  });
  expect(
    screen.getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("platform/Fix Safari");
  expect(host.rename).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    title: "Fix Safari",
  });
});

it("puts the old title back and says so when the host refuses the new one", async () => {
  host.rename.mockRejectedValue(new Error("refused"));
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(
    within(await titleHeading()).getByRole("button", { name: "Fix the login" }),
  );
  const field = screen.getByRole("textbox", { name: "Task title" });
  fireEvent.change(field, { target: { value: "Fix Safari" } });
  fireEvent.keyDown(field, { key: "Enter" });

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(await titleHeading()).toHaveTextContent("Fix the login");
});

it("opens the title for renaming from the menu, with the focus in it", async () => {
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const menu = await openMenu();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Rename" }));

  const field = await screen.findByRole("textbox", { name: "Task title" });
  await vi.waitFor(() => {
    expect(field).toHaveFocus();
  });
  expect(field).toHaveAttribute("maxLength", "120");
});

it("opens the title for renaming when the URL asks for it, with the focus in it, then forgets the ask", async () => {
  openView(
    {
      tasks: [task(READY)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    { path: `/tasks/${TASK_ID}/work` },
  );
  await screen.findByText("Work route");

  await router.navigate({
    to: "/tasks/$taskId",
    params: { taskId: TASK_ID },
    search: { rename: true },
  });

  const field = await screen.findByRole("textbox", { name: "Task title" });
  await vi.waitFor(() => {
    expect(field).toHaveFocus();
  });
  await vi.waitFor(() => {
    expect(router.state.location.href).toBe(VIEW_PATH);
  });
  expect(screen.getByRole("textbox", { name: "Task title" })).toBe(field);

  fireEvent.keyDown(field, { key: "Escape" });
  expect(await titleHeading()).toHaveTextContent("Fix the login");
  router.history.back();
  await screen.findByText("Work route");
  router.history.forward();

  expect(await titleHeading()).toHaveTextContent("Fix the login");
  expect(
    screen.queryByRole("textbox", { name: "Task title" }),
  ).not.toBeInTheDocument();
});

it("copies the branch name and says so", async () => {
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const menu = await openMenu();
  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Copy branch name" }),
  );

  expect(clipboard.writeText).toHaveBeenCalledExactlyOnceWith(BRANCH);
  expect(await screen.findByText("Branch name copied")).toBeInTheDocument();
});

it("says nothing when the clipboard refuses the branch name", async () => {
  clipboard.writeText.mockRejectedValue(new Error("denied"));
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const menu = await openMenu();
  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Copy branch name" }),
  );

  expect(clipboard.writeText).toHaveBeenCalledExactlyOnceWith(BRANCH);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByText("Branch name copied")).not.toBeInTheDocument();
});

function documentsSection(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Documents" });
}

it("lists the documents of a ready task in the order the host gives, the initial prompt under the task's title", async () => {
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: [PLAN, PROMPT],
  });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const list = await screen.findByRole("list", { name: "Documents" });
  const items = await within(list).findAllByRole("listitem");
  expect(host.documents).toHaveBeenCalledWith({ taskId: TASK_ID });
  expect(await documentsSection()).toHaveTextContent(/^Documents2/);
  expect(items.map((item) => item.getAttribute("aria-posinset"))).toEqual([
    "1",
    "2",
  ]);
  expect(items[0]).toHaveAttribute("aria-setsize", "2");
  expect(items[0]).toHaveTextContent("The plan");
  expect(items[1]).toHaveTextContent("Fix the login");
  expect(items[1]).toHaveTextContent("task.mdinitial prompt");
  expect(
    within(items[0] ?? list).getByRole("img", { name: "Markdown" }),
  ).toBeInTheDocument();
});

it("tells two documents of the same name apart by their paths, and opens each one", async () => {
  const taskReadme: Document = {
    ...PLAN,
    name: "README.md",
    path: ".verdikt/tasks/fix-the-login/README.md",
    title: "Task readme",
  };
  const rootReadme: Document = {
    ...taskReadme,
    path: "README.md",
    title: "Repo readme",
  };
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: [rootReadme, taskReadme, PROMPT],
  });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const list = await screen.findByRole("list", { name: "Documents" });
  const links = await within(list).findAllByRole("link");

  expect(links.map((link) => link.textContent)).toEqual([
    expect.stringContaining("Repo readme"),
    expect.stringContaining("Task readme"),
    expect.stringContaining("Fix the login"),
  ]);
  expect(links[0]?.getAttribute("href")).toContain(
    encodeURIComponent("README.md"),
  );
  expect(links[1]?.getAttribute("href")).toContain(
    encodeURIComponent(".verdikt/tasks/fix-the-login/README.md"),
  );
  expect(links[0]?.getAttribute("href")).not.toContain(
    encodeURIComponent(".verdikt"),
  );
});

it("lists the task's sessions beside its documents, the most recently active first, then New session", async () => {
  openView({
    tasks: [
      task(READY, {
        state: "off",
        sessions: [
          {
            id: "0190a4c0-0000-7000-9000-000000000001",
            title: "Plan the fix",
            status: "idle",
            markedUnread: false,
            state: "off",
            lastActiveAt: "2026-11-16T09:00:00.000Z",
            conversationMissing: false,
            agent: "claude",
          },
          {
            id: "0190a4c0-0000-7000-9000-000000000002",
            title: "Write the tests",
            status: "idle",
            markedUnread: false,
            state: "off",
            lastActiveAt: "2026-11-16T10:00:00.000Z",
            conversationMissing: false,
            agent: "claude",
          },
        ],
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const section = await screen.findByRole("region", { name: "Sessions" });
  expect(
    within(within(section).getByRole("list"))
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual([
    expect.stringContaining("Write the tests"),
    expect.stringContaining("Plan the fix"),
  ]);
  expect(
    within(section).getByRole("link", { name: "New session" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
  expect(
    within(section).getByText("A new session turns the task back on."),
  ).toBeInTheDocument();
});

it("greys New session out in the task view when Claude Code is missing", async () => {
  host.find.mockResolvedValue({ installation: null });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const section = await screen.findByRole("region", { name: "Sessions" });
  expect(
    await within(section).findByRole("button", { name: "New session" }),
  ).toHaveAttribute("aria-disabled", "true");
});

it("titles the initial prompt with the task's new title once renamed", async () => {
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: [PROMPT],
  });
  host.rename.mockReturnValue(new Promise(() => undefined));
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const [card] = await screen.findAllByRole("listitem");

  fireEvent.click(
    within(await titleHeading()).getByRole("button", { name: "Fix the login" }),
  );
  const field = screen.getByRole("textbox", { name: "Task title" });
  fireEvent.change(field, { target: { value: "Fix Safari" } });
  fireEvent.keyDown(field, { key: "Enter" });

  await vi.waitFor(() => {
    expect(card).toHaveTextContent("Fix Safari");
  });
});

it("shows the section loading, without a count, while the documents are being read", async () => {
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const section = await documentsSection();
  expect(section).toHaveTextContent(/^DocumentsLoading$/);
  expect(
    within(section).getByRole("status", { name: "Loading" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("list", { name: "Documents" }),
  ).not.toBeInTheDocument();
});

it("asks for no document while the worktree is not ready", async () => {
  openView({
    tasks: [
      task({ kind: "worktree", status: "creating", path: null, failure: null }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await screen.findByText("Creating the worktree…");
  expect(
    screen.queryByRole("region", { name: "Documents" }),
  ).not.toBeInTheDocument();
  expect(host.documents).not.toHaveBeenCalled();
});

it("says when the documents could not be loaded", async () => {
  host.documents.mockRejectedValue(new Error("refused"));
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("Documents could not be loaded."),
  ).toBeInTheDocument();
});

it("shows the layout the URL names, and switches it by a link without asking the host again", async () => {
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: [PLAN, PROMPT],
  });
  openView(
    {
      tasks: [task(READY)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    { path: `${VIEW_PATH}?view=list` },
  );

  const layout = await screen.findByRole("group", { name: "Layout" });
  const list = within(layout).getByRole("link", { name: "List" });
  const grid = within(layout).getByRole("link", { name: "Grid" });
  expect(list).toHaveAttribute("aria-current", "page");
  expect(grid).not.toHaveAttribute("aria-current");
  const rows = await screen.findAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("The planplan.md");

  fireEvent.click(grid);

  await vi.waitFor(() => {
    expect(grid).toHaveAttribute("aria-current", "page");
  });
  expect(list).not.toHaveAttribute("aria-current");
  await vi.waitFor(() => {
    const cards = within(
      screen.getByRole("list", { name: "Documents" }),
    ).getAllByRole("listitem");
    expect(cards[0]).toHaveTextContent("The planReproduce it first.plan.md");
  });
  expect(host.documents).toHaveBeenCalledTimes(1);
});

it("remembers the layout last picked, for the next task opened", async () => {
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: [PLAN, PROMPT],
  });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const layout = await screen.findByRole("group", { name: "Layout" });

  fireEvent.click(within(layout).getByRole("link", { name: "List" }));

  await vi.waitFor(() => {
    expect(router.state.location.search).toEqual({ view: "list" });
  });
  expect(readDocumentView()).toBe("list");

  fireEvent.click(within(layout).getByRole("link", { name: "Grid" }));

  await vi.waitFor(() => {
    expect(router.state.location.search).toEqual({});
  });
  expect(readDocumentView()).toBe("grid");
});

it.each(["grid", "list"])(
  "opens a document in the panel from its link in the %s",
  async (view) => {
    host.documents.mockResolvedValue({
      variantDocuments: [],
      documents: [PLAN, PROMPT],
    });
    openView(
      {
        tasks: [task(READY)],
        flowConversations: [],
        toolConversations: [],
        automationRuns: [],
      },
      { path: `${VIEW_PATH}?view=${view}` },
    );
    const list = await screen.findByRole("list", { name: "Documents" });
    const items = await within(list).findAllByRole("listitem");
    const plan = within(items[0] ?? list).getByRole("link");

    fireEvent.click(plan);

    const path = ".verdikt/tasks/fix-the-login/plan.md";
    await vi.waitFor(() => {
      expect(router.state.location.search).toMatchObject({
        tabs: [path],
        doc: path,
      });
    });
    expect(within(items[1] ?? list).getByRole("link")).toHaveAttribute(
      "href",
      expect.stringContaining("task.md"),
    );
  },
);

const PAGE: Document = { ...PLAN, path: "page.html", kind: "html" };

const NO_COUNT = { name: /open comment/ };

it.each(["grid", "list"])(
  "shows the open comments of each Markdown document in the %s, and their total in the header",
  async (view) => {
    host.documents.mockResolvedValue({
      variantDocuments: [],
      documents: [PLAN, PAGE, PROMPT],
    });
    host.countOpen.mockResolvedValue({
      counts: [
        { path: PROMPT.path, open: 1 },
        { path: PLAN.path, open: 3 },
        { path: PAGE.path, open: 2 },
      ],
    });
    openView(
      {
        tasks: [task(READY)],
        flowConversations: [],
        toolConversations: [],
        automationRuns: [],
      },
      { path: `${VIEW_PATH}?view=${view}` },
    );

    const header = within(await documentsSection());
    expect(
      await header.findByRole("img", { name: "4 open comments" }),
    ).toHaveTextContent("4");
    const counts = screen.getAllByRole("listitem").map((item) => {
      const count = within(item).queryByRole("img", NO_COUNT);
      return count && `${count.textContent ?? ""} ${count.ariaLabel ?? ""}`;
    });
    expect(counts).toEqual(["3 3 open comments", null, "1 1 open comment"]);
    expect(host.countOpen).toHaveBeenCalledExactlyOnceWith({ taskId: TASK_ID });
  },
);

it("marks the open comment count of a document with unread comments, and their total in the header", async () => {
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: [PLAN, PROMPT],
  });
  host.countOpen.mockResolvedValue({
    counts: [
      { path: PROMPT.path, open: 1 },
      { path: PLAN.path, open: 3 },
    ],
  });
  host.listUnread.mockResolvedValue({
    threads: [
      {
        threadId: "0190a4c0-0000-7000-8000-0000000000e1",
        taskId: TASK_ID,
        path: PLAN.path,
        unread: 2,
        firstUnreadId: "0190a4c0-0000-7000-8000-0000000000e2",
      },
    ],
  });
  openView(
    {
      tasks: [task(READY)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    { path: `${VIEW_PATH}?view=list` },
  );

  const header = within(await documentsSection());
  expect(
    await header.findByRole("img", { name: "4 open comments · 2 unread" }),
  ).toHaveAttribute("data-unread", "true");
  const [plan, prompt] = screen.getAllByRole("listitem");
  const unread = within(plan ?? document.body).getByRole("img", {
    name: "3 open comments · 2 unread",
  });
  expect(unread).toHaveTextContent("3");
  expect(unread).toHaveClass("data-unread:text-brand");
  expect(within(unread).getByRole("img", { hidden: true })).toHaveClass(
    "bg-brand",
  );
  expect(
    within(prompt ?? document.body).getByRole("img", NO_COUNT),
  ).not.toHaveAttribute("data-unread");
});

it.each([
  [
    "counts none of them",
    () => Promise.resolve({ counts: [{ path: "gone.md", open: 2 }] }),
  ],
  ["fails", () => Promise.reject(new Error("refused"))],
])(
  "lists the documents with no open comment count when the host %s",
  async (_case, answer: () => Promise<OpenCommentCounts>) => {
    host.documents.mockResolvedValue({
      variantDocuments: [],
      documents: [PLAN, PROMPT],
    });
    host.countOpen.mockImplementation(answer);
    openView({
      tasks: [task(READY)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    expect(await screen.findAllByRole("listitem")).toHaveLength(2);
    await vi.waitFor(() => {
      expect(host.countOpen).toHaveBeenCalledOnce();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("img", NO_COUNT)).not.toBeInTheDocument();
    expect(await documentsSection()).not.toHaveTextContent("·");
  },
);

function turnButton(name: "Turn off" | "Turn on"): Promise<HTMLElement> {
  return screen.findByRole("button", { name });
}

it("says a ready task is on, and offers to turn it off", async () => {
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await turnButton("Turn off")).toBeInTheDocument();
  expect(screen.getByRole("main", { name: "Task" })).toHaveTextContent(
    `Branch ${BRANCH}OnTurn off`,
  );
});

it.each([
  [
    "is being created",
    { kind: "worktree", status: "creating", path: null, failure: null },
  ],
  [
    "failed",
    { kind: "worktree", status: "failed", path: null, failure: "base-missing" },
  ],
] as const)(
  "offers nothing to turn while the worktree %s",
  async (_case, worktree) => {
    openView({
      tasks: [task(worktree)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    await titleHeading();
    expect(
      screen.queryByRole("button", { name: /^Turn/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("main", { name: "Task" })).not.toHaveTextContent(
      /\bOn\b|\bOff\b/,
    );
  },
);

it("offers neither to rename nor archive a picked up task, which keeps its member's title", async () => {
  openView({
    tasks: [
      task(READY, {
        pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const heading = await titleHeading();
  expect(heading).toHaveTextContent("Fix the login");
  expect(
    within(heading).queryByRole("button", { name: "Fix the login" }),
  ).not.toBeInTheDocument();
  const menu = await openMenu();
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Copy branch name"]);
});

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

const MEMBER_VIEW: NonNullable<MemberTaskView> = {
  task: {
    taskId: TASK_ID,
    title: "Fix the login",
    repoName: "platform",
    repoRemote: null,
    branch: BRANCH,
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

it("lists the documents and comments of the member's task on a picked up task, as its board page does, never my worktree's", async () => {
  host.memberTask.mockResolvedValue(MEMBER_VIEW);
  host.documents.mockResolvedValue({
    variantDocuments: [],
    documents: [PLAN, PROMPT],
  });
  openView({
    tasks: [
      task(READY, {
        pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const main = await screen.findByRole("main", { name: "Task" });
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
  expect(host.memberTask).toHaveBeenCalledWith({ taskId: TASK_ID });
  expect(host.documents).not.toHaveBeenCalled();
  expect(host.countOpen).not.toHaveBeenCalled();
  expect(
    within(main).getByRole("heading", { level: 2, name: /^Sessions/u }),
  ).toBeInTheDocument();
});

const PICKED_UP_SESSION: Task["sessions"][number] = {
  id: "0190a4c0-0000-7000-9000-000000000003",
  title: "Review the fix",
  status: "idle",
  markedUnread: false,
  state: "on",
  lastActiveAt: "2026-11-16T10:00:00.000Z",
  conversationMissing: false,
  agent: "claude",
};

it("says a picked up task with a session on is on, as a task of mine does, and turns it off as its row menu does", async () => {
  host.turn.mockReturnValue(new Promise(() => undefined));
  openView({
    tasks: [
      task(READY, {
        pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
        sessions: [PICKED_UP_SESSION],
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const main = await screen.findByRole("main", { name: "Task" });
  expect(main).toHaveTextContent(`Branch ${BRANCH}OnTurn off`);

  fireEvent.click(await turnButton("Turn off"));

  expect(
    await screen.findByText("Task turned off. Worktree and branch are kept."),
  ).toBeInTheDocument();
  expect(host.turn).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    state: "off",
  });
  expect(main).toHaveTextContent(`Branch ${BRANCH}OffTurn on`);
});

const PICKED_UP = {
  pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
} as const;

it("says a picked up task turned off is off, offers to turn it on, and says a new session turns it back on", async () => {
  openView({
    tasks: [
      task(READY, {
        ...PICKED_UP,
        state: "off",
        sessions: [{ ...PICKED_UP_SESSION, state: "off" }],
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const main = await screen.findByRole("main", { name: "Task" });
  expect(await turnButton("Turn on")).toBeInTheDocument();
  expect(main).toHaveTextContent(`Branch ${BRANCH}OffTurn on`);
  expect(
    screen.getByText("A new session turns the task back on."),
  ).toBeInTheDocument();
});

it("turns a picked up task on and stays on its page once the host answered", async () => {
  const answer = Promise.withResolvers<null>();
  host.turn.mockReturnValue(answer.promise);
  const queryClient = openView({
    tasks: [task(READY, { ...PICKED_UP, state: "off" })],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await turnButton("Turn on"));
  await vi.waitFor(() => {
    expect(host.turn).toHaveBeenCalledExactlyOnceWith({
      taskId: TASK_ID,
      state: "on",
    });
  });

  expect(router.state.location.pathname).toBe(VIEW_PATH);
  answer.resolve(null);
  await vi.waitFor(() => {
    expect(queryClient.isMutating()).toBe(0);
  });

  expect(screen.queryByText("Work route")).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(VIEW_PATH);
});

it("greys Turn on out on a picked up task when Claude Code is missing", async () => {
  host.find.mockResolvedValue({ installation: null });
  openView({
    tasks: [task(READY, { ...PICKED_UP, state: "off" })],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const button = await turnButton("Turn on");
  await vi.waitFor(() => {
    expect(button).toHaveAttribute("aria-disabled", "true");
  });
  fireEvent.click(button);

  expect(host.turn).not.toHaveBeenCalled();
});

it("says a picked up task whose scripts stopped is on, and offers to turn it off", async () => {
  const { result } = renderHook(() => useTaskRunningActions());
  act(() => {
    result.current.apply([{ taskId: TASK_ID, running: "stopped" }]);
  });
  onTestFinished(() => {
    act(() => {
      result.current.apply([{ taskId: TASK_ID, running: "running" }]);
    });
  });
  openView({
    tasks: [task(READY, PICKED_UP)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const main = await screen.findByRole("main", { name: "Task" });
  expect(
    await screen.findByRole("button", { name: "Turn off" }),
  ).toBeInTheDocument();
  expect(main).toHaveTextContent(`Branch ${BRANCH}OnTurn off`);
});

it("says a picked up task whose member archived it is off, with no turn, and says why", async () => {
  openView({
    tasks: [
      task(READY, {
        pickedUp: { memberName: "Léa Moreau", memberTaskState: "archived" },
        state: "off",
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const main = await screen.findByRole("main", { name: "Task" });
  expect(
    await within(main).findByText(
      "Léa Moreau archived this task. Its sessions stay readable, but no new one can start.",
    ),
  ).toBeInTheDocument();
  expect(main).toHaveTextContent(`Branch ${BRANCH}Off`);
  expect(
    screen.queryByRole("button", { name: /^(Turn|Resume)/ }),
  ).not.toBeInTheDocument();
});

it("heads a picked up task with who created it", async () => {
  openView({
    tasks: [
      task(READY, {
        pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const main = await screen.findByRole("main", { name: "Task" });
  expect(within(main).getByText("Léa Moreau")).toBeInTheDocument();
  expect(
    within(main).getByRole("img", { name: "Created by Léa Moreau" }),
  ).toHaveTextContent(/^L$/u);
});

it("heads a task of mine with no creator", async () => {
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const main = await screen.findByRole("main", { name: "Task" });
  expect(
    within(main).queryByRole("img", { name: /^Created by/u }),
  ).not.toBeInTheDocument();
});

it("does not open the title of a picked up task for renaming when the URL asks for it", async () => {
  openView(
    {
      tasks: [
        task(READY, {
          pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
        }),
      ],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    { path: `${VIEW_PATH}?rename=true` },
  );

  expect(await titleHeading()).toHaveTextContent("Fix the login");
  expect(
    screen.queryByRole("textbox", { name: "Task title" }),
  ).not.toBeInTheDocument();
});

it("turns the task off at once, says its worktree and branch are kept, and asks the host", async () => {
  host.turn.mockReturnValue(new Promise(() => undefined));
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await turnButton("Turn off"));

  expect(await turnButton("Turn on")).toBeInTheDocument();
  expect(screen.getByRole("main", { name: "Task" })).toHaveTextContent(
    "OffTurn on",
  );
  expect(
    await screen.findByText("Task turned off. Worktree and branch are kept."),
  ).toBeInTheDocument();
  expect(host.turn).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    state: "off",
  });
});

it("turns an off task on at once, and says it is turning on", async () => {
  host.turn.mockReturnValue(new Promise(() => undefined));
  openView({
    tasks: [task(READY, { state: "off" })],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await turnButton("Turn on"));

  expect(await turnButton("Turn off")).toBeInTheDocument();
  expect(await screen.findByText("Turning on…")).toBeInTheDocument();
  expect(host.turn).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    state: "on",
  });
});

it("puts the task back on and says so when the host refuses to turn it off", async () => {
  host.turn.mockRejectedValue(new Error("refused"));
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await turnButton("Turn off"));

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(await turnButton("Turn off")).toBeInTheDocument();
});

it("sends two quick turns to the host one after the other, and ends in the last state", async () => {
  const first = Promise.withResolvers<null>();
  host.turn.mockReturnValueOnce(first.promise).mockResolvedValue(null);
  host.list.mockResolvedValue({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await turnButton("Turn off"));
  fireEvent.click(await turnButton("Turn on"));

  expect(await turnButton("Turn off")).toBeInTheDocument();
  expect(host.turn).toHaveBeenCalledTimes(1);
  first.resolve(null);
  await vi.waitFor(() => {
    expect(host.turn).toHaveBeenCalledTimes(2);
  });
  expect(host.turn.mock.calls.map(([input]) => input)).toEqual([
    { taskId: TASK_ID, state: "off" },
    { taskId: TASK_ID, state: "on" },
  ]);
});

it("greys Turn on out when Claude Code is missing, and turns nothing on", async () => {
  host.find.mockResolvedValue({ installation: null });
  openView({
    tasks: [task(READY, { state: "off" })],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const button = await turnButton("Turn on");
  await vi.waitFor(() => {
    expect(button).toHaveAttribute("aria-disabled", "true");
  });
  fireEvent.click(button);

  expect(host.turn).not.toHaveBeenCalled();
});

it("forgets what it knew of the task's scripts once the host turned it off, and not before", async () => {
  const answer = Promise.withResolvers<null>();
  host.turn.mockReturnValue(answer.promise);
  const queryClient = openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const launch = scriptRunQuery(TASK_ID, "launch").queryKey;
  const teardown = scriptRunQuery(TASK_ID, "teardown").queryKey;
  const passed: ScriptRun = {
    taskId: TASK_ID,
    script: "launch",
    repoName: "platform",
    worktree: "~/Verdikt/worktrees/platform/fix-the-login",
    file: ".verdikt/launch.sh",
    port: 4300,
    state: { status: "passed", question: null, runningSince: null, end: null },
    lines: [],
    dropped: 0,
    next: 0,
  };
  queryClient.setQueryData(launch, passed);
  queryClient.setQueryData(teardown, { ...passed, script: "teardown" });

  fireEvent.click(await turnButton("Turn off"));
  await vi.waitFor(() => {
    expect(host.turn).toHaveBeenCalledOnce();
  });

  expect(queryClient.getQueryData(launch)).toBeDefined();
  answer.resolve(null);
  await vi.waitFor(() => {
    expect(queryClient.getQueryData(launch)).toBeUndefined();
    expect(queryClient.getQueryData(teardown)).toBeUndefined();
  });
});

it("shows the question the route gives it beside the task", async () => {
  openView(
    {
      tasks: [task(READY, { state: "off" })],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    { question: <p>Trust teardown?</p> },
  );

  expect(await screen.findByText("Trust teardown?")).toBeInTheDocument();
});

it("stays on the task's view once the host turned it on, where the task is on, and opens no work route", async () => {
  const answer = Promise.withResolvers<null>();
  host.turn.mockReturnValue(answer.promise);
  const queryClient = openView({
    tasks: [task(READY, { state: "off" })],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await turnButton("Turn on"));
  await vi.waitFor(() => {
    expect(host.turn).toHaveBeenCalledOnce();
  });
  answer.resolve(null);
  await vi.waitFor(() => {
    expect(queryClient.isMutating()).toBe(0);
  });

  expect(screen.queryByText("Work route")).not.toBeInTheDocument();
  expect(await turnButton("Turn off")).toBeInTheDocument();
  expect(screen.getByRole("main", { name: "Task" })).toHaveTextContent(
    "OnTurn off",
  );
  expect(router.state.location.pathname).toBe(VIEW_PATH);
});

it("stays on the view when the host refuses to turn the task on", async () => {
  host.turn.mockRejectedValue(new Error("refused"));
  openView({
    tasks: [task(READY, { state: "off" })],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await turnButton("Turn on"));

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(await turnButton("Turn on")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(VIEW_PATH);
});

it("stays on the view once the host turned the task off", async () => {
  host.turn.mockResolvedValue(null);
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await turnButton("Turn off"));
  await vi.waitFor(() => {
    expect(host.turn).toHaveBeenCalledOnce();
  });
  await turnButton("Turn on");

  expect(router.state.location.pathname).toBe(VIEW_PATH);
  expect(screen.queryByText("Work route")).not.toBeInTheDocument();
});

const FLOW_SESSION = "0190a4c0-0000-7000-9000-0000000000f1";

const FLOW_TASK_RUN: TaskRun = {
  agent: "claude",
  taskId: TASK_ID,
  runId: "run-1",
  flowName: "ship",
  number: 1,
  keptFrom: null,
  numbered: false,
  status: "running",
  stop: null,
  paused: false,
  stepIndex: 0,
  stepCount: 2,
  outputs: [],
  steps: [
    {
      agent: "claude",
      workflow: null,
      seq: 0,
      stepId: "plan",
      round: 0,
      looped: false,
      earlierSessionIds: [],
      kept: false,
      variants: null,
      keepFailure: null,
      status: "success",
      target: { kind: "session", sessionId: FLOW_SESSION },
      item: null,
      lane: null,
      workspace: "shared",
      merge: null,
      join: null,
      resolving: null,
      sub: null,
    },
  ],
};

const FLOW_RUN: FlowRun = {
  runId: "run-1",
  status: "running",
  flowName: "ship",
  source: null,
  steps: [
    {
      kind: "skill",
      id: "plan",
      skill: "plan",
      version: null,
      args: null,
      prompt: "/plan",
      transition: "waits",
      status: "success",
      round: 0,
    },
    {
      kind: "skill",
      id: "open-pr",
      skill: "open-pr",
      version: null,
      args: null,
      prompt: "/open-pr",
      transition: "waits",
      status: null,
      round: 0,
    },
  ],
  seq: 0,
  stepIndex: 0,
  round: 0,
  missing: [],
  continues: false,
  skipTo: [],
  reruns: [],
  stop: null,
  conflict: null,
  suspension: null,
  answer: null,
  paused: false,
  done: false,
  upcoming: 1,
  next: null,
  parent: null,
};

it("adds the flow's next step and its graph to More actions, before Archive, and opens the graph from it", async () => {
  host.taskRuns.mockResolvedValue({ runs: [FLOW_TASK_RUN] });
  host.flowRun.mockResolvedValue(FLOW_RUN);
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  await screen.findByRole("region", { name: "Flow run" });

  const menu = await openMenu();
  await within(menu).findByRole("menuitem", { name: /Next step: \/open-pr/u });
  const names = within(menu)
    .getAllByRole("menuitem")
    .map((item) => item.textContent);
  expect(names.slice(-3)).toEqual([
    "Next step: /open-pr⌥⌘↵",
    "Open flow graph⌥⌘G",
    "Archive",
  ]);

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: /Open flow graph/u }),
  );

  const line = await screen.findByRole("region", { name: "Flow run" });
  await vi.waitFor(() => {
    expect(
      within(line).getByRole("button", { name: /\/ship/u }),
    ).toHaveAttribute("aria-expanded", "true");
  });
});

it("shows the run its address names, unfolded on its graph, and the last one otherwise", async () => {
  host.taskRuns.mockResolvedValue({
    runs: [
      { ...FLOW_TASK_RUN, flowName: "earlier" },
      { ...FLOW_TASK_RUN, runId: "run-2", number: 2, flowName: "later" },
    ],
  });
  host.flowRun.mockResolvedValue(FLOW_RUN);
  openView(
    {
      tasks: [task(READY)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    { path: `${VIEW_PATH}?graph=true&run=${FLOW_TASK_RUN.runId}` },
  );

  const line = await screen.findByRole("region", { name: "Flow run" });
  await vi.waitFor(() => {
    expect(
      within(line).getByRole("button", { name: /\/earlier/u }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  const layout = await screen.findByRole("group", { name: "Layout" });
  expect(within(layout).getByRole("link", { name: "Grid" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const list = within(layout).getByRole("link", { name: "List" });
  fireEvent.click(list);
  await vi.waitFor(() => {
    expect(list).toHaveAttribute("aria-current", "page");
  });
  expect(
    within(line).getByRole("button", { name: /\/earlier/u }),
  ).toBeInTheDocument();
});

function pressShortcut(id: ShortcutFired["id"]): void {
  act(() => {
    for (const listener of host.shortcuts) {
      listener({ id, index: 0 });
    }
  });
}

it("moves the task's flow to its next step on the shortcut, once for two quick presses", async () => {
  host.taskRuns.mockResolvedValue({ runs: [FLOW_TASK_RUN] });
  host.flowRun.mockResolvedValue(FLOW_RUN);
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  await vi.waitFor(() => {
    expect(host.flowRun).toHaveBeenCalledWith({ sessionId: FLOW_SESSION });
  });
  const menu = await openMenu();
  await within(menu).findByRole("menuitem", { name: /Next step: \/open-pr/u });

  pressShortcut("next-flow-step");
  pressShortcut("next-flow-step");

  await vi.waitFor(() => {
    expect(host.nextStep).toHaveBeenCalledWith({
      sessionId: FLOW_SESSION,
      fromStep: 0,
    });
  });
  expect(host.nextStep).toHaveBeenCalledOnce();
});

it("offers no next step while the task's worktree is missing, from the menu or the shortcut", async () => {
  host.taskRuns.mockResolvedValue({ runs: [FLOW_TASK_RUN] });
  host.flowRun.mockResolvedValue(FLOW_RUN);
  host.presence.mockResolvedValue({
    kind: "missing",
    shown: "~/Verdikt/worktrees/platform/fix-the-login",
    branch: { name: "verdikt/fix-the-login", state: "kept", base: "main" },
  });
  openView({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  await vi.waitFor(() => {
    expect(host.flowRun).toHaveBeenCalledWith({ sessionId: FLOW_SESSION });
  });
  await vi.waitFor(() => {
    expect(host.presence).toHaveBeenCalled();
  });

  const menu = await openMenu();
  await within(menu).findByRole("menuitem", { name: /Open flow graph/u });
  pressShortcut("next-flow-step");

  expect(
    within(menu).queryByRole("menuitem", { name: /Next step/u }),
  ).not.toBeInTheDocument();
  expect(host.nextStep).not.toHaveBeenCalled();
});

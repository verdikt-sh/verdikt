import { ORPCError } from "@orpc/client";
import type {
  AgentModels,
  FlowDetail,
  FlowSummary,
  MemberTaskView,
  PickUpRepo,
  Preferences,
  RepoList,
  SkillList,
  Task,
  TaskList,
  TaskRun,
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
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLAUDE } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewSessionContainer } from "~/features/new-task/new-session.container";
import { useFlowFillActions } from "~/features/new-task/stores/flow-fills";
import { agentModelsQuery } from "~/lib/agent-queries";
import {
  flowListQuery,
  preferencesQuery,
  repoListQuery,
  skillListQuery,
  taskListQuery,
  taskRunsQuery,
} from "~/lib/host-queries";
import { validateNewTaskSearch } from "~/lib/new-task-search";

const host = vi.hoisted(() => ({
  listTasks: vi.fn<() => Promise<unknown>>(),
  createSession: vi.fn<(input: unknown) => Promise<unknown>>(),
  listRepos: vi.fn<() => Promise<unknown>>(),
  addRepo: vi.fn<() => Promise<unknown>>(),
  memberTask: vi.fn<() => Promise<unknown>>(),
  pickUp: vi.fn<(input: unknown) => Promise<unknown>>(),
  pickUpRepo: vi.fn<() => Promise<unknown>>(),
  getPreferences: vi.fn<() => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
  getFlow: vi.fn<(input: unknown) => Promise<unknown>>(),
  listFlows: vi.fn<() => Promise<unknown>>(),
  listSkills: vi.fn<(input: unknown) => Promise<unknown>>(),
  findClaudeCode: vi.fn<() => Promise<unknown>>(),
  listModels: vi.fn<() => Promise<unknown>>(),
  getScript: vi.fn<() => Promise<unknown>>(),
  prepare: vi.fn<(input: unknown) => Promise<unknown>>(),
  trust: vi.fn<(input: unknown) => Promise<unknown>>(),
  createTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  listLabels: vi.fn<() => Promise<unknown>>(),
  taskStart: vi.fn<(input: unknown) => Promise<unknown>>(),
  setLabels: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: {
      list: () => host.listTasks(),
      create: (input: unknown) => host.createTask(input),
    },
    label: {
      tasks: () => host.listLabels(),
      set: (input: unknown) => host.setLabels(input),
    },
    session: { create: (input: unknown) => host.createSession(input) },
    repo: {
      list: () => host.listRepos(),
      add: () => host.addRepo(),
      taskStart: (input: unknown) => host.taskStart(input),
    },
    team: {
      task: () => host.memberTask(),
      pickUp: (input: unknown) => host.pickUp(input),
      pickUpRepo: () => host.pickUpRepo(),
    },
    preference: {
      get: () => host.getPreferences(),
      set: (input: unknown) => host.setPreference(input),
    },
    skill: { list: (input: unknown) => host.listSkills(input) },
    agentProvider: {
      find: () => host.findClaudeCode(),
      models: () => host.listModels(),
    },
    script: { get: () => host.getScript() },
    flow: {
      list: () => host.listFlows(),
      get: (input: unknown) => host.getFlow(input),
      prepare: (input: unknown) => host.prepare(input),
      trust: (input: unknown) => host.trust(input),
    },
  };
  return fakeHost(client as never);
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const OTHER_TASK_ID = "0190a4c0-0000-7000-8000-000000000002";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const PLATFORM = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
  firstName: "ada",
  root: "/code/platform",
  startBranch: null,
};
const WIDGET = {
  id: "0190a4c0-0000-7000-8000-0000000000bb",
  name: "widget",
  firstName: "ada",
  root: "/code/widget",
  startBranch: null,
};
const PREFERENCES: Preferences = {
  theme: "system",
  lightTheme: "light",
  darkTheme: "dark",
  firstLaunch: "done",
  lastRepo: null,
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
  agent: null,
  defaultAgent: null,
  agentChoices: {},
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "agent",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  shortcuts: {},
  currentOrganisation: null,
};
const MODELS: AgentModels = {
  complete: false,
  hooksOff: false,
  models: [
    {
      value: "opus",
      displayName: "Opus",
      description: "For complex tasks",
      effortLevels: ["low", "medium", "high", "xhigh", "max"],
      supportsFastMode: true,
      isDefault: false,
      disabled: false,
      version: null,
      older: false,
      resolvedModel: null,
    },
    {
      value: "haiku",
      displayName: "Haiku",
      description: null,
      effortLevels: [],
      supportsFastMode: false,
      isDefault: false,
      disabled: false,
      version: null,
      older: false,
      resolvedModel: null,
    },
  ],
};
const SKILLS: SkillList = {
  skills: [
    { name: "code-review", description: "Review a branch.", level: "project" },
    { name: "tdd", description: null, level: "project" },
  ],
  outranked: [],
  folders: { project: [], personal: [] },
};
const CHECKED: FlowSummary = {
  id: "project:/code/widget:checked",
  token: "/checked",
  name: "checked",
  description: null,
  level: "project",
  repoPath: "/code/widget",
  stepCount: 2,
  launchAsk: "text",
  inputs: [],
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
};
const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const WORKTREE: Task["worktree"] = {
  kind: "worktree",
  status: "ready",
  path: "/tmp/w",
  failure: null,
};

function task({
  id,
  state,
  title,
}: Pick<Task, "id" | "state" | "title">): Task {
  return {
    id,
    title,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [
      {
        id: SESSION_ID,
        title,
        status: "idle",
        markedUnread: false,
        state: "off",
        lastActiveAt: "2026-11-16T10:00:00.000Z",
        conversationMissing: false,
        agent: "claude",
      },
    ],
    repoName: "widget",
    branch: "ada/fix-the-login",
    worktree: WORKTREE,
    state,
  };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const call of Object.values(host)) call.mockReset();
  host.listTasks.mockReturnValue(new Promise(() => undefined));
  host.createTask.mockReturnValue(new Promise(() => undefined));
  host.listLabels.mockResolvedValue({ tasks: [] });
  host.taskStart.mockResolvedValue({ startRef: null });
  host.listRepos.mockReturnValue(new Promise(() => undefined));
  host.memberTask.mockResolvedValue(null);
  host.pickUp.mockResolvedValue({});
  host.getPreferences.mockReturnValue(new Promise(() => undefined));
  host.setPreference.mockResolvedValue(null);
  host.getFlow.mockReturnValue(new Promise(() => undefined));
  host.listFlows.mockReturnValue(new Promise(() => undefined));
  host.listSkills.mockReturnValue(new Promise(() => undefined));
  host.findClaudeCode.mockReturnValue(new Promise(() => undefined));
  host.listModels.mockReturnValue(new Promise(() => undefined));
  host.getScript.mockReturnValue(new Promise(() => undefined));
  host.prepare.mockResolvedValue({
    flow: null,
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [],
  });
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type Opening = {
  state?: Task["state"];
  preferences?: Preferences;
  models?: AgentModels | null;
  at?: string;
  flows?: FlowSummary[] | null;
  runs?: TaskRun[];
  worktree?: Task["worktree"];
  pickedUp?: Task["pickedUp"];
};

async function openNewSession({
  state = "on",
  preferences = PREFERENCES,
  models = MODELS,
  at = TASK_ID,
  flows = [],
  runs = [],
  worktree = WORKTREE,
  pickedUp = null,
}: Opening = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, {
    tasks: [
      {
        ...task({ id: TASK_ID, state, title: "Fix the login" }),
        worktree,
        pickedUp,
      },
      task({ id: OTHER_TASK_ID, state: "on", title: "Dark mode" }),
    ],
    flowConversations: [],
    toolConversations: [],
  });
  queryClient.setQueryData<RepoList>(repoListQuery().queryKey, {
    repos: [PLATFORM, WIDGET],
  });
  queryClient.setQueryData(preferencesQuery().queryKey, preferences);
  if (models !== null) {
    queryClient.setQueryData(agentModelsQuery(CLAUDE.id).queryKey, models);
  }
  const start = { startRef: null, taskId: at === TASK_ID ? at : null };
  queryClient.setQueryData(
    skillListQuery(WIDGET.id, { ...start, agent: CLAUDE.id }).queryKey,
    SKILLS,
  );
  if (flows !== null) {
    queryClient.setQueryData(flowListQuery(WIDGET.id, start).queryKey, {
      flows,
    });
  }
  queryClient.setQueryData(taskRunsQuery([at]).queryKey, { runs });
  const router = routerAt(
    () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <ToasterMount />
          <header>
            <HeaderSlot name="title" />
          </header>
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
    at,
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const prompt = await screen.findByRole("textbox", { name: "Prompt" });
  fireEvent.change(prompt, { target: { value: "" } });
  return {
    prompt,
    router,
    pathname: () => router.state.location.pathname,
    tasks: () => queryClient.getQueryData<TaskList>(taskListQuery().queryKey),
  };
}

function routerAt(root: () => React.ReactNode, at: string) {
  const rootRoute = createRootRoute({ component: root });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: () => <Outlet />,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/new-session",
          component: NewSessionContainer,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/sessions/$sessionId",
          component: () => <p>Session</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/runs/$runId/steps/$seq",
          component: () => <p>Step</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId",
          component: () => <p>Task view</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/new-task",
          validateSearch: validateNewTaskSearch,
          component: () => <p>New task</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${at}/new-session`],
    }),
  });
}

function pressConfirm(): void {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

it("asks for a new standalone session in a task that has a flow run, and says it runs outside the flow", async () => {
  await openNewSession({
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
        steps: [],
      },
    ],
  });

  expect(
    screen.getAllByRole("heading", {
      level: 1,
      name: "New standalone session",
    }),
  ).toHaveLength(2);
  expect(
    screen.getByText("Runs in the worktree of the task, outside the flow."),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(
      "Runs in the task's worktree, next to its other sessions.",
    ),
  ).not.toBeInTheDocument();
});

it("asks for a new session in the task, with the prompt focused, and says where it runs", async () => {
  const { prompt } = await openNewSession();

  expect(
    screen.getAllByRole("heading", { level: 1, name: "New session" }),
  ).toHaveLength(2);
  expect(screen.getByText(/^in/u)).toHaveTextContent("in Fix the login");
  expect(screen.getByRole("link", { name: "Fix the login" })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}`,
  );
  expect(prompt).toHaveFocus();
  expect(prompt).toHaveAttribute("placeholder", "What should this session do?");
  expect(
    screen.getByText(
      "Runs in the task's worktree, next to its other sessions.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /^Repository/u }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Model: Opus" }),
  ).toBeInTheDocument();
});

it("says that launching turns a task that is off back on", async () => {
  await openNewSession({ state: "off" });

  const note = screen.getByText(
    /This task is off\. Launching turns it back on:/u,
    { selector: "p" },
  );
  expect(note).toHaveTextContent(
    "This task is off. Launching turns it back on: launch, then the agent.",
  );
  expect(
    within(note).getByText("launch", { selector: "p > span" }),
  ).toBeInTheDocument();
});

it("launches with ⌘↵: the session is first under its task at once, the draft is emptied and the session opens", async () => {
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const { prompt, pathname, tasks } = await openNewSession({
    preferences: { ...PREFERENCES, effort: "max", permissionMode: "ask" },
  });
  fireEvent.change(prompt, { target: { value: "Add a test\nfor the expiry" } });

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledOnce();
  });
  const [input] = host.createSession.mock.calls[0] ?? [];
  const { id } = input as { id: string };
  expect(input).toEqual({
    id: expect.stringMatching(UUID_V7),
    withoutTools: [],
    askToolsOf: [],
    taskId: TASK_ID,
    inputs: null,
    prompt: "Add a test\nfor the expiry",
    from: "base",
    agent: "claude",
    model: "opus",
    effort: "max",
    permissionMode: "ask",
    fastMode: false,
  });
  expect(tasks()?.tasks[0]?.sessions.map((one) => one.id)).toEqual([
    id,
    SESSION_ID,
  ]);
  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${TASK_ID}/sessions/${id}`);
  });
  expect(localStorage.getItem("verdikt:new-session-drafts")).toBeNull();
});

it.each([
  { model: "opus", sent: true },
  { model: "haiku", sent: false },
])(
  "asks for fast mode only where $model supports it",
  async ({ model, sent }) => {
    host.createSession.mockReturnValue(new Promise(() => undefined));
    const { prompt } = await openNewSession({
      preferences: { ...PREFERENCES, model, fastMode: true },
    });
    fireEvent.change(prompt, { target: { value: "Add a test" } });

    pressConfirm();

    await vi.waitFor(() => {
      expect(host.createSession).toHaveBeenCalledWith(
        expect.objectContaining({ model, fastMode: sent }),
      );
    });
  },
);

const LISTED: AgentModels = {
  complete: true,
  hooksOff: false,
  models: [
    {
      value: "claude-sonnet-4-6",
      displayName: "Sonnet 4.6",
      description: null,
      effortLevels: ["low", "medium", "high"],
      supportsFastMode: false,
      isDefault: false,
      disabled: false,
      version: null,
      older: false,
      resolvedModel: null,
    },
    ...MODELS.models,
  ],
};

it("launches with the effort picked for this launch, and leaves the default effort as it was", async () => {
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewSession();
  fireEvent.change(prompt, { target: { value: "Add a test" } });
  fireEvent.pointerDown(screen.getByRole("button", { name: "Effort: High" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Max" }));
  expect(screen.getByRole("button", { name: "Effort: Max" })).toBeVisible();

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ effort: "max" }),
    );
  });
  expect(host.setPreference).not.toHaveBeenCalled();
});

it("sends the effort the model uses, not a kept level it lacks", async () => {
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewSession({
    preferences: { ...PREFERENCES, model: "claude-sonnet-4-6", effort: "max" },
    models: LISTED,
  });
  fireEvent.change(prompt, { target: { value: "Add a test" } });
  expect(screen.getByRole("button", { name: "Effort: High" })).toBeVisible();

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ model: "claude-sonnet-4-6", effort: "high" }),
    );
  });
});

it("turns fast mode on from its toggle, and sends it with ⌘↵ from the toggle", async () => {
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewSession();
  fireEvent.change(prompt, { target: { value: "Add a test" } });

  fireEvent.click(
    screen.getByRole("button", { name: "Fast mode, billed in usage credits" }),
  );
  await vi.waitFor(() => {
    expect(host.setPreference).toHaveBeenCalledWith({
      name: "fastMode",
      value: true,
    });
  });
  await vi.waitFor(() => {
    expect(
      screen.getByRole("button", {
        name: "Fast mode, billed in usage credits",
      }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  fireEvent.keyDown(
    screen.getByRole("button", { name: "Fast mode, billed in usage credits" }),
    { key: "Enter", code: "Enter", metaKey: true },
  );

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ model: "opus", fastMode: true }),
    );
  });
});

it("refuses a kept model Claude Code no longer offers: says why, and Launch and ⌘↵ start nothing", async () => {
  const { prompt } = await openNewSession({
    preferences: { ...PREFERENCES, model: "claude-opus-4-1" },
    models: LISTED,
  });
  fireEvent.change(prompt, { target: { value: "Add a test" } });

  expect(screen.getByRole("alert")).toHaveTextContent(
    "The agent of this session no longer offers its model. Start a new session with another model.",
  );
  expect(
    screen.getByRole("button", { name: "Model: claude-opus-4-1" }),
  ).toBeVisible();
  pressConfirm();
  fireEvent.click(screen.getByRole("button", { name: /^Launch/u }));

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.createSession).not.toHaveBeenCalled();
});

it("refuses no kept model while Claude Code gave no list", async () => {
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewSession({
    preferences: { ...PREFERENCES, model: "claude-opus-4-1" },
  });
  fireEvent.change(prompt, { target: { value: "Add a test" } });

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  pressConfirm();

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ model: "claude-opus-4-1" }),
    );
  });
});

it("takes the session away, says why, comes back to New session and gives the prompt back when the host refuses it", async () => {
  host.createSession.mockRejectedValue(
    new ORPCError("TASK.OFF", { message: "TASK.OFF" }),
  );
  const { prompt, pathname, tasks } = await openNewSession();
  fireEvent.change(prompt, { target: { value: "Add a test" } });

  pressConfirm();

  expect(
    await screen.findByText(
      "This task is off. Its worktree and branch are kept.",
    ),
  ).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${TASK_ID}/new-session`);
  });
  await vi.waitFor(() => {
    expect(screen.getByRole("textbox", { name: "Prompt" })).toHaveValue(
      "Add a test",
    );
  });
  expect(tasks()?.tasks[0]?.sessions.map((one) => one.id)).toEqual([
    SESSION_ID,
  ]);
});

it("says the session could not be created when the host gives no reason", async () => {
  host.createSession.mockRejectedValue(new Error("lost"));
  const { prompt } = await openNewSession();
  fireEvent.change(prompt, { target: { value: "Add a test" } });

  pressConfirm();

  expect(
    await screen.findByText("The session could not be created."),
  ).toBeInTheDocument();
});

it("keeps one draft per task, which comes back when the screen opens again", async () => {
  const first = await openNewSession();
  fireEvent.change(first.prompt, { target: { value: "Add a test" } });
  expect(localStorage.getItem("verdikt:new-session-drafts") ?? "").toContain(
    "Add a test",
  );

  await act(async () => {
    await first.router.navigate({
      to: "/tasks/$taskId/new-session",
      params: { taskId: OTHER_TASK_ID },
    });
  });
  expect(await screen.findByRole("textbox", { name: "Prompt" })).toHaveValue(
    "",
  );

  await act(async () => {
    await first.router.navigate({
      to: "/tasks/$taskId/new-session",
      params: { taskId: TASK_ID },
    });
  });
  expect(await screen.findByRole("textbox", { name: "Prompt" })).toHaveValue(
    "Add a test",
  );
});

it("holds a prompt longer than 100 000 characters back, and says why", async () => {
  const { prompt } = await openNewSession();
  fireEvent.change(prompt, { target: { value: "x".repeat(100_001) } });

  pressConfirm();

  expect(screen.getByRole("alert")).toHaveTextContent(
    "This prompt is too long to start an agent with.",
  );
  expect(host.createSession).not.toHaveBeenCalled();
});

it("says it needs Claude Code in place of its form when Claude Code is missing, and launches nothing", async () => {
  host.findClaudeCode.mockResolvedValue({ installation: null });
  const { prompt } = await openNewSession();

  expect(
    await screen.findByText(
      "Needs a coding agent, and none is installed on this device.",
    ),
  ).toBeInTheDocument();
  expect(prompt).not.toBeInTheDocument();
  pressConfirm();
  expect(host.createSession).not.toHaveBeenCalled();
});

it("lists the skills of the task's repo from what is loaded, without asking the host on opening", async () => {
  const { prompt } = await openNewSession();
  expect(host.listSkills).not.toHaveBeenCalled();

  fireEvent.change(prompt, { target: { value: "/" } });

  expect(
    screen.getAllByRole("option").map((option) => option.textContent ?? ""),
  ).toEqual(["/code-reviewReview a branch.", "/tdd"]);
  expect(host.listSkills).toHaveBeenCalledWith({
    repoId: WIDGET.id,
    agent: "claude",
    startRef: null,
    taskId: TASK_ID,
  });
});

it("offers to load the models again when the host could not list them", async () => {
  host.listModels.mockRejectedValueOnce(new Error("lost"));
  await openNewSession({ models: null });
  const menu = await screen.findByRole("button", { name: "Model: opus" });
  host.listModels.mockResolvedValue(MODELS);
  fireEvent.pointerDown(menu, { button: 0, ctrlKey: false });

  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Load the models again" }),
  );

  expect(
    await screen.findByRole("button", { name: "Model: Opus" }),
  ).toBeInTheDocument();
});

it("goes back to the task with Esc while the prompt is empty", async () => {
  const { prompt, pathname } = await openNewSession();

  fireEvent.keyDown(prompt, { key: "Escape", code: "Escape" });

  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${TASK_ID}`);
  });
});

it("says the task is not found when it is not in the list", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  const router = routerAt(() => <Outlet />, TASK_ID);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText("Page not found")).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "New session" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "Prompt" }),
  ).not.toBeInTheDocument();
});

it("asks the host about a flow before it adds it, and opens its first script step once the host answers", async () => {
  host.prepare.mockResolvedValue({
    flow: "checked",
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [],
  });
  const { promise, resolve } = Promise.withResolvers<unknown>();
  host.createSession.mockReturnValue(promise);
  const { prompt, pathname } = await openNewSession({
    flows: [CHECKED],
  });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledOnce();
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({
      repoId: WIDGET.id,
      prompt: "/checked the logout",
    }),
  );
  expect(pathname()).toBe(`/tasks/${TASK_ID}/new-session`);
  resolve({
    session: null,
    flowStep: { kind: "step", runId: "run-1", seq: 0 },
  });

  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${TASK_ID}/runs/run-1/steps/0`);
  });
});

const CHECK_QUESTION = {
  role: "flow",
  level: "project",
  root: "/code/widget",
  startBranch: null,
  script: "scripts/check.sh",
  reason: "new",
  fingerprint: "abc",
  content: "#!/bin/sh\nexit 0\n",
  diff: null,
} as const;

it.each([
  ["still loads", () => new Promise(() => undefined)],
  ["did not load", () => Promise.reject(new Error("lost"))],
])(
  "asks about the scripts of a flow typed while the flow list %s, instead of a refused start",
  async (_state, listed) => {
    host.listFlows.mockImplementation(listed);
    host.prepare.mockResolvedValue({
      refused: null,
      missing: [],
      missingAgents: [],
      secrets: [],
      tools: null,
      signIns: [],
      flowTrusts: [],
      questions: [CHECK_QUESTION],
    });
    const { prompt } = await openNewSession({ flows: null });
    fireEvent.change(prompt, { target: { value: "/checked the logout" } });
    pressConfirm();

    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "Run the script of this flow?",
    );
    expect(host.createSession).not.toHaveBeenCalled();
  },
);

it("starts a skill typed while the flow list still loads, once the host says it is no flow", async () => {
  host.listFlows.mockReturnValue(new Promise(() => undefined));
  host.createSession.mockImplementation((input) =>
    Promise.resolve({ ...(input as object), flowStep: null }),
  );
  const { prompt, pathname } = await openNewSession({ flows: null });
  fireEvent.change(prompt, { target: { value: "/tdd the logout" } });
  pressConfirm();

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/sessions\//u);
  });
  expect(host.prepare).toHaveBeenCalledOnce();
  expect(host.createSession).toHaveBeenCalledOnce();
});

it("opens the session of a plain prompt at once while the flow list still loads", async () => {
  host.listFlows.mockReturnValue(new Promise(() => undefined));
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const { prompt, pathname } = await openNewSession({ flows: null });
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  pressConfirm();

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/sessions\//u);
  });
  expect(host.prepare).not.toHaveBeenCalled();
});

it("opens the session of a skill at once, asking the host nothing, once the flow list loaded", async () => {
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const { prompt, pathname } = await openNewSession({ flows: [CHECKED] });
  fireEvent.change(prompt, { target: { value: "/tdd the logout" } });
  pressConfirm();

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/sessions\//u);
  });
  expect(host.prepare).not.toHaveBeenCalled();
});

const CHECKED_DETAIL: FlowDetail = {
  ...CHECKED,
  deletable: false,
  notReadyIn: [],
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5" },
  localChanges: null,
  label: "widget",
  path: ".verdikt/flows/checked.yaml",
  modelsAsked: [],
  defaults: {
    model: null,
    effort: null,
    permissions: "default",
    trustTools: false,
  },
  inputs: [],
  steps: [],
  agents: ["claude"],
  problemDetail: null,
};

it.each([
  {
    kind: "a project flow",
    detail: CHECKED_DETAIL,
    version: "origin/main",
  },
  {
    kind: "a flow only on this computer",
    detail: {
      ...CHECKED_DETAIL,
      source: { kind: "working-tree" as const },
      local: { files: 1, only: true, outdated: false, branch: "main" },
    },
    version: "your local copy",
  },
  {
    kind: "a personal flow",
    detail: { ...CHECKED_DETAIL, level: "personal" as const, source: null },
    version: "your personal flow",
  },
])(
  "says which version of $kind the session runs",
  async ({ detail, version }) => {
    host.getFlow.mockResolvedValue(detail);
    const { prompt } = await openNewSession({ flows: [CHECKED] });
    expect(screen.queryByText(/runs from/u)).not.toBeInTheDocument();

    fireEvent.change(prompt, {
      target: { value: `${CHECKED.token} the logout` },
    });

    expect(
      await screen.findByText(/runs from/u, { selector: "p" }),
    ).toHaveTextContent(`${CHECKED.token} runs from ${version}.`);
  },
);

it("offers the local copy of a flow with local changes, and runs the one picked", async () => {
  host.createSession.mockReturnValue(new Promise(() => undefined));
  host.getFlow.mockResolvedValue({
    ...CHECKED_DETAIL,
    local: { files: 1, only: false, outdated: false, branch: "main" },
    localChanges: {
      files: [{ path: "scripts/build.sh", change: "changed", diff: null }],
      stepCount: 1,
      problem: null,
      problemDetail: null,
    },
  });
  const { prompt } = await openNewSession({ flows: [CHECKED] });
  fireEvent.change(prompt, {
    target: { value: `${CHECKED.token} the logout` },
  });

  const runFrom = await screen.findByRole("group", { name: "Run from" });
  expect(
    within(runFrom).getByRole("button", { name: "origin/main · a1b2c3d" }),
  ).toHaveAttribute("aria-current", "page");
  fireEvent.click(
    within(runFrom).getByRole("button", { name: "main · 1 file differs" }),
  );
  pressConfirm();

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ from: "local" }),
    );
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({ from: "local", taskId: TASK_ID }),
  );
});
it("says a session of a task without a worktree runs in the checkout", async () => {
  await openNewSession({ worktree: { ...WORKTREE, kind: "checkout" } });

  expect(
    screen.getByText("Runs in your checkout: this task has no worktree."),
  ).toBeInTheDocument();
});

const ON_MEMBER_TASK =
  "Runs on your machine, in your own worktree. The agent can read Sam's documents.";

it("offers no repository in the task of a member I already run in, and says what The agent can read there", async () => {
  await openNewSession({
    pickedUp: { memberName: "Sam Rivera", memberTaskState: "on" },
  });

  expect(
    screen.getAllByRole("heading", {
      level: 1,
      name: "New standalone session",
    }),
  ).toHaveLength(2);
  expect(screen.getByText(ON_MEMBER_TASK)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /^Repository/u }),
  ).not.toBeInTheDocument();
});

const MEMBER_TASK_ID = "0190a4c0-0000-7000-8000-000000000042";

const MEMBER_TASK: NonNullable<MemberTaskView> = {
  task: {
    taskId: MEMBER_TASK_ID,
    title: "Fix the login redirect",
    repoName: "gateway",
    repoRemote: null,
    branch: "sam/fix-the-login-redirect",
    createdAt: "2026-11-20T10:00:00.000Z",
    archivedAt: null,
  },
  member: { id: "sam", name: "Sam Rivera" },
  activity: null,
  documents: [],
  next: 1,
};

const HERE: PickUpRepo = {
  repo: { id: WIDGET.id, name: WIDGET.name },
  settled: false,
};

const NOT_HERE: PickUpRepo = { repo: null, settled: false };

async function openOnMemberTask(
  matched: PickUpRepo,
  { flows = [] }: Pick<Opening, "flows"> = {},
) {
  host.memberTask.mockResolvedValue(MEMBER_TASK);
  host.pickUpRepo.mockResolvedValue(matched);
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const opened = await openNewSession({ at: MEMBER_TASK_ID, flows });
  await screen.findByRole("button", {
    name: matched.repo === null ? /Choose a repository$/u : /^Model/u,
  });
  return opened;
}

it("starts a session on the task of a member in its repository, known here: the session opens at once under the task", async () => {
  const { prompt, pathname, tasks } = await openOnMemberTask(HERE);
  expect(
    await screen.findByRole("button", { name: "Repository: widget" }),
  ).toBeInTheDocument();
  expect(screen.getByText(ON_MEMBER_TASK)).toBeInTheDocument();
  expect(screen.getByText(/^in/u)).toHaveTextContent(
    "in Fix the login redirect",
  );
  fireEvent.change(prompt, { target: { value: "Review the plan" } });

  pressConfirm();

  await vi.waitFor(() => {
    expect(pathname()).toMatch(
      new RegExp(`^/tasks/${MEMBER_TASK_ID}/sessions/`, "u"),
    );
  });
  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: MEMBER_TASK_ID,
        prompt: "Review the plan",
      }),
    );
  });
  expect(host.pickUp).toHaveBeenCalledExactlyOnceWith({
    taskId: MEMBER_TASK_ID,
    repoId: WIDGET.id,
  });
  expect(tasks()?.tasks[0]).toMatchObject({
    id: MEMBER_TASK_ID,
    repoName: "widget",
    pickedUp: { memberName: "Sam Rivera" },
    sessions: [{ title: "Review the plan" }],
  });
});

it("asks about launch.sh before it makes a worktree for the task of a member, and Cancel starts nothing", async () => {
  host.prepare.mockResolvedValue({
    flow: null,
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [
      { ...CHECK_QUESTION, role: "launch", script: ".verdikt/launch.sh" },
    ],
  });
  const { prompt } = await openOnMemberTask(HERE);
  await screen.findByRole("button", { name: "Repository: widget" });
  fireEvent.change(prompt, { target: { value: "Review the plan" } });
  pressConfirm();

  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Run the script of this task?",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await vi.waitFor(() => {
    expect(prompt).toHaveValue("Review the plan");
  });
  expect(host.pickUp).not.toHaveBeenCalled();
  expect(host.createSession).not.toHaveBeenCalled();
});

it("asks for the repository when its own is not here: Launch opens the list, and starts once one is chosen", async () => {
  const { prompt } = await openOnMemberTask(NOT_HERE);
  expect(
    screen.getByText(
      (_text, element) =>
        element?.tagName === "P" &&
        element.textContent ===
          "gateway is not on this device. Choose the repository to run in.",
    ),
  ).toBeInTheDocument();
  fireEvent.change(prompt, { target: { value: "Review the plan" } });

  fireEvent.click(screen.getByRole("button", { name: /^Launch/u }));

  const list = await screen.findByRole("menu");
  expect(
    within(list)
      .getAllByRole("menuitemradio")
      .map((item) => item.textContent),
  ).toEqual(["platform", "widget"]);
  expect(host.pickUp).not.toHaveBeenCalled();
  fireEvent.click(
    within(list).getByRole("menuitemradio", { name: "platform" }),
  );
  expect(await screen.findByText(ON_MEMBER_TASK)).toBeInTheDocument();
  pressConfirm();

  await vi.waitFor(() => {
    expect(host.pickUp).toHaveBeenCalledExactlyOnceWith({
      taskId: MEMBER_TASK_ID,
      repoId: PLATFORM.id,
    });
  });
});

it("runs in a repository just added from the list", async () => {
  const added = { ...PLATFORM, id: "added", name: "gateway-fork" };
  host.addRepo.mockResolvedValue(added);
  host.listRepos.mockResolvedValue({ repos: [PLATFORM, WIDGET, added] });
  await openOnMemberTask(NOT_HERE);

  pressConfirm();
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Add a repository…" }),
  );

  expect(
    await screen.findByRole("button", { name: "Repository: gateway-fork" }),
  ).toBeInTheDocument();
});

it("does not offer another repository once a worktree was made for the task", async () => {
  await openOnMemberTask({ ...HERE, settled: true });

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("button", { name: /^Repository/u }),
    ).not.toBeInTheDocument();
  });
  expect(screen.getByText(ON_MEMBER_TASK)).toBeInTheDocument();
});

it("asks about a flow launched on the task of a member in the chosen repository", async () => {
  const { prompt } = await openOnMemberTask(HERE, { flows: [CHECKED] });
  await screen.findByRole("button", { name: "Repository: widget" });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledOnce();
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({ repoId: WIDGET.id, taskId: null }),
  );
});

it("says which version of a flow runs on the task of a member, and runs the local one once picked", async () => {
  host.getFlow.mockResolvedValue({
    ...CHECKED_DETAIL,
    local: { files: 1, only: false, outdated: false, branch: "main" },
    localChanges: {
      files: [{ path: "scripts/build.sh", change: "changed", diff: null }],
      stepCount: 1,
      problem: null,
      problemDetail: null,
    },
  });
  const { prompt } = await openOnMemberTask(HERE, { flows: [CHECKED] });
  await screen.findByRole("button", { name: "Repository: widget" });
  fireEvent.change(prompt, {
    target: { value: `${CHECKED.token} the logout` },
  });
  const runFrom = await screen.findByRole("group", { name: "Run from" });
  fireEvent.click(
    within(runFrom).getByRole("button", { name: "main · 1 file differs" }),
  );

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: MEMBER_TASK_ID, from: "local" }),
    );
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({ from: "local", repoId: WIDGET.id, taskId: null }),
  );
});

it("gives the prompt back when the session on the task of a member cannot start", async () => {
  host.pickUp.mockRejectedValue(
    new ORPCError("TEAM.MEMBER_TASK_GONE", {
      message: "TEAM.MEMBER_TASK_GONE",
    }),
  );
  const { prompt, pathname, tasks } = await openOnMemberTask(HERE);
  await screen.findByRole("button", { name: "Repository: widget" });
  fireEvent.change(prompt, { target: { value: "Review the plan" } });

  pressConfirm();

  expect(
    await screen.findByText("This task is no longer shared with you."),
  ).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${MEMBER_TASK_ID}/new-session`);
  });
  expect(await screen.findByRole("textbox", { name: "Prompt" })).toHaveValue(
    "Review the plan",
  );
  expect(tasks()?.tasks.map(({ id }) => id)).toEqual([TASK_ID, OTHER_TASK_ID]);
});

function question(): Promise<HTMLElement> {
  return screen.findByRole("dialog", {
    name: "Change client on this task?",
  });
}

function clientField(): Promise<HTMLElement> {
  return screen.findByRole("combobox", { name: /^client/u });
}

async function change(): Promise<void> {
  fireEvent.click(
    within(await question()).getByRole("button", {
      name: /^Change and launch/u,
    }),
  );
}

describe("a flow that sets a label the task already has", () => {
  const REPORT: FlowSummary = {
    ...CHECKED,
    id: "project:/code/widget:report",
    token: "/report",
    name: "report",
    launchAsk: "inputs",
    inputs: [
      {
        name: "client",
        types: ["text"],
        required: true,
        default: null,
        label: null,
        description: null,
        options: [],
        many: false,
        min: null,
        max: null,
        items: null,
        secret: false,
        suggests: false,
        strict: false,
        budget: null,
      },
    ],
    labels: [{ key: "client", value: { kind: "input", name: "client" } }],
  };

  async function blockedBy(text: string, more: FlowSummary["inputs"] = []) {
    const opened = await openWith(text, {
      flows: [
        {
          ...REPORT,
          inputs: [...REPORT.inputs, ...more],
          labels: [
            ...REPORT.labels,
            { key: "project", value: { kind: "text", text: "reports" } },
          ],
        },
      ],
    });
    pressConfirm();
    const dialog = await screen.findByRole("dialog", {
      name: "/report needs a task of its own",
    });
    return { ...opened, dialog };
  }

  async function openWith(
    text: string,
    { editable = true, ...opening }: Opening & { editable?: boolean } = {},
  ) {
    host.listLabels.mockResolvedValue({
      tasks: [
        {
          taskId: TASK_ID,
          editable,
          nameable: true,
          labels: [
            { key: "client", value: "acme", origin: "hand", by: null },
            { key: "project", value: "audit", origin: "hand", by: null },
          ],
        },
      ],
    });
    host.setLabels.mockResolvedValue(null);
    host.createSession.mockReturnValue(new Promise(() => undefined));
    const opened = await openNewSession({ flows: [REPORT], ...opening });
    await waitFor(() => {
      expect(host.listLabels).toHaveBeenCalled();
    });
    fireEvent.change(opened.prompt, { target: { value: text } });
    return opened;
  }

  async function launchFor(
    client: string,
    opening: Parameters<typeof openWith>[1] = {},
  ) {
    const opened = await openWith(`/report ${client}`, opening);
    pressConfirm();
    return opened;
  }

  it("waits for the flows before it starts one, then asks", async () => {
    const { promise, resolve } = Promise.withResolvers<unknown>();
    host.listFlows.mockReturnValue(promise);
    await launchFor("nova", { flows: null });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^Launch/u })).toHaveAttribute(
        "aria-busy",
        "true",
      );
    });
    expect(host.prepare).not.toHaveBeenCalled();
    resolve({ flows: [REPORT] });

    expect(await question()).toBeInTheDocument();
    expect(host.createSession).not.toHaveBeenCalled();
  });

  it("starts what waited for the flows once none of them asks for another label", async () => {
    const { promise, resolve } = Promise.withResolvers<unknown>();
    host.listFlows.mockReturnValue(promise);
    await launchFor("acme", { flows: null });
    resolve({ flows: [REPORT] });

    await waitFor(() => {
      expect(host.createSession).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("starts nothing, and says so, when the flows cannot be read", async () => {
    host.listFlows.mockRejectedValue(new Error("lost"));
    const { prompt } = await launchFor("nova", { flows: null });

    expect(
      await screen.findByText("Your flows could not be loaded."),
    ).toBeInTheDocument();
    expect(prompt).toHaveValue("/report nova");
    expect(host.prepare).not.toHaveBeenCalled();
    expect(host.createSession).not.toHaveBeenCalled();
  });

  it("does not start by itself a prompt changed while the flows load", async () => {
    const { promise, resolve } = Promise.withResolvers<unknown>();
    host.listFlows.mockReturnValue(promise);
    const { prompt } = await launchFor("acme", { flows: null });
    fireEvent.change(prompt, { target: { value: "/report acme, please" } });
    resolve({ flows: [REPORT] });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^Launch/u }),
      ).not.toHaveAttribute("aria-busy");
    });
    expect(host.createSession).not.toHaveBeenCalled();
  });

  it("asks before it changes the client of the task, on Cancel", async () => {
    const { prompt } = await launchFor("nova");

    const dialog = await question();
    expect(dialog).toHaveTextContent("Label clientacmeLabel clientnova");
    expect(dialog).toHaveTextContent(
      "for the whole task, including the costs it already has",
    );
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    await vi.waitFor(() => {
      expect(cancel).toHaveFocus();
    });
    fireEvent.click(cancel);

    await vi.waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(prompt).toHaveValue("/report nova");
    expect(host.prepare).not.toHaveBeenCalled();
    expect(host.createSession).not.toHaveBeenCalled();
  });

  it("starts the flow in this task once the change is confirmed", async () => {
    await launchFor("nova");

    await change();

    await vi.waitFor(() => {
      expect(host.createSession).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ prompt: "/report nova", inputs: null }),
      );
    });
    expect(host.setLabels).not.toHaveBeenCalled();
  });

  it("asks only for a new task when the flow always sets another label, and keeps the prompt on Cancel", async () => {
    const { prompt, dialog } = await blockedBy("/report nova");

    expect(dialog).toHaveTextContent("This task hasLabel projectaudit");
    expect(dialog).toHaveTextContent("This flow setsLabel projectreports");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await vi.waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(prompt).toHaveValue("/report nova");
    expect(host.createSession).not.toHaveBeenCalled();
    expect(host.createTask).not.toHaveBeenCalled();
  });

  it("starts it in a new task, from the branch of this one and with what the fields show", async () => {
    const startRef = "refs/remotes/origin/next";
    host.taskStart.mockResolvedValue({ startRef });
    const { dialog } = await blockedBy("/report");

    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Start in a new task/u }),
    );

    await vi.waitFor(() => {
      expect(host.createTask).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          repoId: WIDGET.id,
          startRef,
          prompt: "/report",
          inputs: { client: "acme" },
          labels: [],
        }),
      );
    });
    expect(host.taskStart).toHaveBeenCalledWith({
      repoId: WIDGET.id,
      taskId: TASK_ID,
    });
    expect(host.createSession).not.toHaveBeenCalled();
  });

  it("opens the New task page, filled in, for a flow with a secret input", async () => {
    const startRef = "refs/remotes/origin/next";
    host.taskStart.mockResolvedValue({ startRef });
    const { router, dialog } = await blockedBy(
      "/report nova",
      REPORT.inputs.map((input) => ({ ...input, name: "token", secret: true })),
    );

    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Start in a new task/u }),
    );

    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe("/new-task");
    });
    expect(router.state.location.search).toMatchObject({
      flow: REPORT.id,
      repo: WIDGET.id,
      like: TASK_ID,
    });
    const { read } = renderHook(useFlowFillActions).result.current;
    expect(read(REPORT.id)).toMatchObject({
      values: { client: "nova" },
      like: { branch: { ref: startRef }, secrets: [] },
    });
    expect(host.createTask).not.toHaveBeenCalled();
  });

  it("gives the prompt back when the new task cannot start", async () => {
    host.taskStart.mockRejectedValue(new Error("lost"));
    const { prompt, dialog } = await blockedBy("/report nova");

    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Start in a new task/u }),
    );

    await vi.waitFor(() => {
      expect(host.taskStart).toHaveBeenCalledOnce();
    });
    await vi.waitFor(() => {
      expect(prompt).toHaveValue("/report nova");
    });
    expect(host.createTask).not.toHaveBeenCalled();
  });

  it("fills the client of the task in, and starts without a question", async () => {
    await openWith("/report");
    expect(await clientField()).toHaveValue("acme");

    pressConfirm();

    await vi.waitFor(() => {
      expect(host.createSession).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ prompt: "/report", inputs: null }),
      );
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks about a client changed in its field, keeps it on Cancel, then sends it", async () => {
    await openWith("/report");
    fireEvent.change(await clientField(), { target: { value: "nova" } });
    pressConfirm();
    fireEvent.click(
      within(await question()).getByRole("button", { name: "Cancel" }),
    );
    await vi.waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(await clientField()).toHaveValue("nova");

    pressConfirm();
    await change();

    const sent = { prompt: "/report", inputs: { client: "nova" } };
    await vi.waitFor(() => {
      expect(host.createSession).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining(sent),
      );
    });
    expect(host.prepare).toHaveBeenCalledWith(expect.objectContaining(sent));
  });

  it("gives the changed client back when the flow is refused", async () => {
    await openWith("/report");
    host.createSession.mockRejectedValue(new Error("lost"));
    fireEvent.change(await clientField(), { target: { value: "nova" } });
    pressConfirm();
    await change();

    await vi.waitFor(() => {
      expect(host.createSession).toHaveBeenCalledOnce();
    });
    await vi.waitFor(async () => {
      expect(await clientField()).toHaveValue("nova");
    });
    expect(screen.getByRole("textbox", { name: "Prompt" })).toHaveValue(
      "/report",
    );
  });

  it.each([
    ["the client is the same", "ACME", true],
    ["the labels are not mine to change", "nova", false],
  ])("asks nothing when %s", async (_case, client, editable) => {
    await launchFor(client, { editable });

    await vi.waitFor(() => {
      expect(host.createSession).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

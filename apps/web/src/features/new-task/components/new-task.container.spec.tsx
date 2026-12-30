import { ORPCError } from "@orpc/client";
import type {
  AgentModels,
  FlowDetail,
  FlowList,
  FlowSummary,
  Preferences,
  RepoList,
  SkillList,
  TaskList,
} from "@repo/sdk";
import { DESKTOP_GLOBAL } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { CLAUDE, AGENTS } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { flowTrust, startTool, startTools } from "~/__tests__/tools";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewTaskContainer } from "~/features/new-task/new-task.container";
import { agentModelsQuery, agentsQuery } from "~/lib/agent-queries";
import {
  flowListQuery,
  preferencesQuery,
  repoListQuery,
  skillListQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { validateNewTaskSearch } from "~/lib/new-task-search";
import { AT_DEFAULT } from "~/lib/start-ask";

const host = vi.hoisted(() => ({
  listTasks: vi.fn<() => Promise<unknown>>(),
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  listRepos: vi.fn<() => Promise<unknown>>(),
  add: vi.fn<() => Promise<unknown>>(),
  getPreferences: vi.fn<() => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
  listSkills: vi.fn<(input: unknown) => Promise<unknown>>(),
  findClaudeCode: vi.fn<(input?: { agent: string }) => Promise<unknown>>(),
  listModels: vi.fn<() => Promise<unknown>>(),
  prepare: vi.fn<(input: unknown) => Promise<unknown>>(),
  trust: vi.fn<(input: unknown) => Promise<unknown>>(),
  signIn: vi.fn<(input: unknown) => Promise<unknown>>(),
  signInSettled: vi.fn<(input: unknown) => Promise<unknown>>(),
  listFlows: vi.fn<() => Promise<unknown>>(),
  getFlow: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: {
      list: () => host.listTasks(),
      create: (input: unknown) => host.create(input),
    },
    repo: { list: () => host.listRepos(), add: () => host.add() },
    team: { pickUpRepo: () => Promise.resolve({ repo: null }) },
    preference: {
      get: () => host.getPreferences(),
      set: (input: unknown) => host.setPreference(input),
    },
    skill: { list: (input: unknown) => host.listSkills(input) },
    agentProvider: {
      find: (input: { agent: string }) => host.findClaudeCode(input),
      models: () => host.listModels(),
    },
    flow: {
      list: () => host.listFlows(),
      get: (input: unknown) => host.getFlow(input),
      prepare: (input: unknown) => host.prepare(input),
      trust: (input: unknown) => host.trust(input),
      runStep: () => Promise.resolve(null),
      taskRuns: () => Promise.resolve({ runs: [] }),
    },
    script: { step: () => Promise.resolve(null) },
    mcpServer: {
      signIn: (input: unknown) => host.signIn(input),
      signInSettled: (input: unknown) => host.signInSettled(input),
    },
  };
  return fakeHost(client as never);
});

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
const ALIAS = {
  description: null,
  effortLevels: ["low", "medium", "high", "xhigh", "max"],
  supportsFastMode: false,
  isDefault: false,
  disabled: false,
  version: null,
  older: false,
  resolvedModel: null,
} as const satisfies Partial<AgentModels["models"][number]>;
const MODELS: AgentModels = {
  complete: false,
  hooksOff: false,
  models: [
    {
      ...ALIAS,
      value: "fable",
      displayName: "Fable",
      description: "For the hardest tasks",
      effortLevels: [...ALIAS.effortLevels],
    },
    {
      ...ALIAS,
      value: "opus",
      displayName: "Opus",
      description: "For complex tasks",
      effortLevels: [...ALIAS.effortLevels],
      supportsFastMode: true,
    },
    {
      ...ALIAS,
      value: "sonnet",
      displayName: "Sonnet",
      description: "Fast and capable",
      effortLevels: [...ALIAS.effortLevels],
    },
    {
      ...ALIAS,
      value: "haiku",
      displayName: "Haiku",
      description: "Fastest, for small tasks",
      effortLevels: [],
    },
  ],
};
const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const call of Object.values(host)) call.mockReset();
  host.listTasks.mockReturnValue(new Promise(() => undefined));
  host.prepare.mockResolvedValue({
    flow: null,
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    flowTrusts: [],
    signIns: [],
    questions: [],
  });
  host.listRepos.mockReturnValue(new Promise(() => undefined));
  host.listFlows.mockResolvedValue({ flows: [] });
  host.getFlow.mockResolvedValue(null);
  host.getPreferences.mockReturnValue(new Promise(() => undefined));
  host.setPreference.mockResolvedValue(null);
  host.listSkills.mockReturnValue(new Promise(() => undefined));
  host.findClaudeCode.mockReturnValue(new Promise(() => undefined));
  host.listModels.mockReturnValue(new Promise(() => undefined));
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, DESKTOP_GLOBAL);
});

const SKILLS: SkillList = {
  skills: [
    { name: "code-review", description: "Review a branch.", level: "project" },
    {
      name: "create-plan",
      description: "Write a phased plan.",
      level: "project",
    },
    { name: "tdd", description: null, level: "project" },
  ],
  outranked: [],
  folders: { project: [], personal: [] },
};

type Opening = {
  repos?: RepoList | null;
  preferences?: Preferences | null;
  skills?: SkillList | null;
  models?: AgentModels | null;
  flows?: FlowList | null;
  draft?: "kept" | "emptied";
  search?: string;
};

async function openNewTask({
  repos = { repos: [PLATFORM, WIDGET] },
  preferences = PREFERENCES,
  skills = SKILLS,
  models = MODELS,
  flows = null,
  draft = "emptied",
  search = "?flow=none",
}: Opening = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (repos !== null) {
    queryClient.setQueryData(repoListQuery().queryKey, repos);
  }
  if (preferences !== null) {
    queryClient.setQueryData(preferencesQuery().queryKey, preferences);
  }
  if (skills !== null) {
    queryClient.setQueryData(
      skillListQuery(PLATFORM.id, { ...AT_DEFAULT, agent: CLAUDE.id }).queryKey,
      skills,
    );
  }
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  if (models !== null) {
    queryClient.setQueryData(agentModelsQuery(CLAUDE.id).queryKey, models);
  }
  if (flows !== null) {
    queryClient.setQueryData(flowListQuery(PLATFORM.id).queryKey, flows);
  }
  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <ToasterMount />
        <Outlet />
      </TooltipProvider>
    ),
  });
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: Outlet,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([
        createRoute({
          getParentRoute: () => appRoute,
          path: "/new-task",
          validateSearch: validateNewTaskSearch,
          component: NewTaskContainer,
        }),
      ]),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId",
        component: () => <p>Task</p>,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/sessions/$sessionId",
        component: () => <p>Session</p>,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/runs/$runId/steps/$seq",
        component: () => <p>Step</p>,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/",
        component: () => <p>Home</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [`/new-task${search}`] }),
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const prompt = await screen.findByRole("textbox", { name: "Prompt" });
  if (draft === "emptied") {
    fireEvent.change(prompt, { target: { value: "" } });
  }
  return {
    prompt,
    leave: view.unmount,
    goHome: () => act(() => router.navigate({ to: "/" })),
    search: () => router.state.location.search,
    pathname: () => router.state.location.pathname,
    tasks: () => queryClient.getQueryData<TaskList>(taskListQuery().queryKey),
    repos: () => queryClient.getQueryData<RepoList>(repoListQuery().queryKey),
    preferences: () =>
      queryClient.getQueryData<Preferences>(preferencesQuery().queryKey),
  };
}

function pressEscape(on: HTMLElement): void {
  fireEvent.keyDown(on, { key: "Escape", code: "Escape" });
}

function openMenu(name: string | RegExp): void {
  fireEvent.pointerDown(screen.getByRole("button", { name }), {
    button: 0,
    ctrlKey: false,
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

function launchButton(): HTMLElement {
  return screen.getByRole("button", { name: /^Launch/ });
}

it("asks what we are working on, with the prompt focused and the first repo chosen", async () => {
  const { prompt } = await openNewTask();

  expect(
    screen.getByRole("heading", { name: "What are we working on?" }),
  ).toBeInTheDocument();
  expect(prompt).toHaveFocus();
  expect(prompt).toHaveAttribute(
    "placeholder",
    "Describe the task. Type / for skills, drop a file to insert its path.",
  );
  expect(
    screen.getByRole("button", { name: "Repository: platform" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Runs in its own worktree.")).toBeInTheDocument();
  expect(screen.queryByText(/launch\.sh/u)).not.toBeInTheDocument();
});

it("warns that a local draft may be missing from the task's worktree, and still launches it", async () => {
  const spike = {
    id: "project:/code/platform:spike",
    token: "/spike",
    name: "spike",
    description: null,
    level: "project",
    repoPath: "/code/platform",
    stepCount: 1,
    launchAsk: "text",
    inputs: [],
    onCheckout: false,
    launchable: true,
    problem: null,
    local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
    deletedLocally: false,
    labels: [],
  } satisfies FlowSummary;
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask({
    flows: { flows: [spike] },
  });
  fireEvent.change(prompt, { target: { value: "/spike the cache" } });

  expect(screen.getByRole("status")).toHaveTextContent(
    "/spike is a local draft: it runs as it is on this computer, with its scripts and skills.",
  );
  fireEvent.click(launchButton());
  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "/spike the cache" }),
    );
  });
});

const CHECKED: FlowSummary = {
  id: "project:/code/platform:checked",
  token: "/checked",
  name: "checked",
  description: null,
  level: "project",
  repoPath: "/code/platform",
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

it("says a prompt that starts a flow of the checkout runs there, not in a worktree", async () => {
  const { prompt } = await openNewTask({
    flows: { flows: [{ ...CHECKED, onCheckout: true }] },
  });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });

  expect(
    screen.getByText("Runs in your checkout, with no worktree."),
  ).toBeInTheDocument();
});

const CHECKED_DETAIL: FlowDetail = {
  ...CHECKED,
  deletable: false,
  notReadyIn: [],
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5" },
  label: "platform",
  path: ".verdikt/flows/checked.yaml",
  modelsAsked: [],
  defaults: { model: null, effort: null, permissions: null, trustTools: false },
  agents: ["claude"],
  problemDetail: null,
  localChanges: null,
  steps: [],
};

it("says which version a flow typed in the prompt runs, and nothing for a plain prompt", async () => {
  host.getFlow.mockResolvedValue(CHECKED_DETAIL);
  const { prompt } = await openNewTask({ flows: { flows: [CHECKED] } });
  fireEvent.change(prompt, { target: { value: "fix the logout" } });
  expect(screen.queryByText(/runs from/u)).not.toBeInTheDocument();

  fireEvent.change(prompt, { target: { value: "/checked the logout" } });

  expect(
    await screen.findByText(/runs from/u, { selector: "p" }),
  ).toHaveTextContent("/checked runs from origin/main.");
});

it("offers the local copy of a flow typed in the prompt, and launches the version picked", async () => {
  const local = {
    files: 1,
    only: false,
    outdated: false,
    branch: "feat/logout",
  };
  host.create.mockReturnValue(new Promise(() => undefined));
  host.getFlow.mockResolvedValue({
    ...CHECKED_DETAIL,
    local,
    localChanges: {
      files: [],
      stepCount: 2,
      problem: null,
      problemDetail: null,
    },
  } satisfies FlowDetail);
  const { prompt } = await openNewTask({
    flows: { flows: [{ ...CHECKED, local }] },
  });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });

  const runFrom = await screen.findByRole("group", { name: "Run from" });
  expect(
    within(runFrom).getByRole("button", { name: "origin/main · a1b2c3d" }),
  ).toHaveAttribute("aria-current", "page");
  fireEvent.click(
    within(runFrom).getByRole("button", {
      name: "feat/logout · 1 file differs",
    }),
  );
  fireEvent.click(launchButton());

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "/checked the logout", from: "local" }),
    );
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({ from: "local" }),
  );
});

const CHECK_QUESTION = {
  role: "flow",
  level: "project",
  root: "/code/platform",
  startBranch: null,
  script: "scripts/check.sh",
  reason: "new",
  fingerprint: "abc",
  content: "#!/bin/sh\nexit 0\n",
  diff: null,
} as const;

it("asks once about the scripts of a flow, then approves them, creates the task and opens its first step", async () => {
  host.prepare.mockResolvedValue({
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    flowTrusts: [],
    signIns: [],
    questions: [CHECK_QUESTION],
  });
  host.trust.mockResolvedValue({ trusted: 1 });
  host.create.mockImplementation((input) =>
    Promise.resolve({
      ...(input as object),
      flowStep: { kind: "step", runId: "run-1", seq: 0 },
    }),
  );
  const { prompt, pathname } = await openNewTask({
    flows: { flows: [CHECKED] },
  });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.click(launchButton());

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Run the script of this flow?");
  expect(host.create).not.toHaveBeenCalled();
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({
      repoId: PLATFORM.id,
      prompt: "/checked the logout",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: /Trust and start/u }));

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/runs\/run-1\/steps\/0$/u);
  });
  expect(host.trust).toHaveBeenCalledWith(
    expect.objectContaining({ questions: [CHECK_QUESTION] }),
  );
});

it("opens the first step of a flow the host started though the loaded flow list does not name it yet", async () => {
  host.create.mockImplementation((input) =>
    Promise.resolve({
      ...(input as object),
      flowStep: { kind: "step", runId: "run-1", seq: 0 },
    }),
  );
  const { prompt, pathname } = await openNewTask({ flows: { flows: [] } });
  fireEvent.change(prompt, { target: { value: "/piped the logout" } });
  fireEvent.click(launchButton());

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/runs\/run-1\/steps\/0$/u);
  });
});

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
      flowTrusts: [],
      signIns: [],
      questions: [CHECK_QUESTION],
    });
    const { prompt } = await openNewTask();
    fireEvent.change(prompt, { target: { value: "/checked the logout" } });
    fireEvent.click(launchButton());

    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "Run the script of this flow?",
    );
    expect(host.create).not.toHaveBeenCalled();
  },
);

it("starts a skill typed while the flow list still loads, once the host says it is no flow", async () => {
  host.listFlows.mockReturnValue(new Promise(() => undefined));
  host.create.mockImplementation((input) =>
    Promise.resolve({ ...(input as object), flowStep: null }),
  );
  const { prompt, pathname } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "/tdd the logout" } });
  fireEvent.click(launchButton());

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/sessions\//u);
  });
  expect(host.prepare).toHaveBeenCalledOnce();
  expect(host.create).toHaveBeenCalledOnce();
});

const LAUNCH_QUESTION = {
  ...CHECK_QUESTION,
  role: "launch",
  script: ".verdikt/launch.sh",
  fingerprint: "def",
  content: "#!/bin/sh\npnpm install\n",
} as const;
const ASKS_LAUNCH = {
  flow: null,
  refused: null,
  missing: [],
  missingAgents: [],
  secrets: [],
  tools: null,
  flowTrusts: [],
  signIns: [],
  questions: [LAUNCH_QUESTION],
};
const ASKS_NOTHING = { ...ASKS_LAUNCH, questions: [] };

it("asks about launch.sh before it creates the task of a plain prompt, whose text Cancel keeps", async () => {
  host.prepare.mockResolvedValue(ASKS_LAUNCH);
  const { prompt, pathname } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Run the script of this task?");
  expect(dialog).toHaveTextContent("project, new · prepares the worktree");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(screen.getByRole("textbox", { name: "Prompt" })).toHaveTextContent(
    "Fix the logout",
  );
  expect(pathname()).toBe("/new-task");
  expect(host.create).not.toHaveBeenCalled();
  expect(host.trust).not.toHaveBeenCalled();
});

it("creates the task of a plain prompt and opens its session once launch.sh is trusted", async () => {
  host.prepare.mockResolvedValue(ASKS_LAUNCH);
  host.trust.mockResolvedValue({ trusted: 1 });
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt, pathname } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());
  fireEvent.click(
    await screen.findByRole("button", { name: /Trust and start/u }),
  );

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/sessions\//u);
  });
  expect(host.trust).toHaveBeenCalledWith(
    expect.objectContaining({ questions: [LAUNCH_QUESTION] }),
  );
  expect(host.create).toHaveBeenCalledOnce();
});

it("asks again when launch.sh changed while the question was read, and creates nothing before the new answer", async () => {
  host.prepare.mockResolvedValueOnce(ASKS_LAUNCH).mockResolvedValueOnce({
    ...ASKS_LAUNCH,
    questions: [{ ...LAUNCH_QUESTION, content: "#!/bin/sh\npnpm ci\n" }],
  });
  host.trust.mockResolvedValue({ trusted: 0 });
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());
  fireEvent.click(
    await screen.findByRole("button", { name: /Trust and start/u }),
  );

  await vi.waitFor(() => {
    expect(host.prepare).toHaveBeenCalledTimes(2);
  });
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Run the script of this task?",
  );
  expect(host.create).not.toHaveBeenCalled();
});

const STATS = startTool({ name: "stats" });
const LINT = startTool({ name: "lint" });
const ASKS_TOOLS = {
  ...ASKS_NOTHING,
  tools: startTools([STATS, LINT]),
};
const SHOWN = [
  { name: "stats", fingerprint: "stats-one" },
  { name: "lint", fingerprint: "lint-one" },
];

let ahead = 0;

async function answersTools(name: RegExp | string): Promise<void> {
  const button = await screen.findByRole("button", { name });
  ahead += 1000;
  const pressedAt = performance.now() + ahead;
  const clock = vi.spyOn(performance, "now").mockReturnValue(pressedAt);
  fireEvent.click(button);
  clock.mockRestore();
}

it("trusts the version of each tool shown before it creates the task of a plain prompt", async () => {
  host.prepare.mockResolvedValue(ASKS_TOOLS);
  host.trust.mockResolvedValue({ trusted: 2 });
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());
  await answersTools(/^Trust and start/u);

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ withoutTools: [] }),
    );
  });
  expect(host.trust).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ questions: [], tools: SHOWN }),
  );
});

it("starts without the tools, trusts none, and tells the host which ones to leave out", async () => {
  host.prepare.mockResolvedValue(ASKS_TOOLS);
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());
  await answersTools("Start without them");

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ withoutTools: ["stats", "lint"] }),
    );
  });
  expect(host.trust).not.toHaveBeenCalled();
});

it("trusts only the script of the task when it starts without its tools, and does not ask about them again", async () => {
  host.prepare.mockResolvedValue({ ...ASKS_LAUNCH, tools: ASKS_TOOLS.tools });
  host.trust.mockResolvedValueOnce({ trusted: 0 });
  host.trust.mockResolvedValueOnce({ trusted: 1 });
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());
  await answersTools("Trust only the script");

  expect(
    await screen.findByRole("dialog", { name: "Run the script of this task?" }),
  ).toHaveTextContent("A file changed, so nothing started.");
  expect(host.trust).toHaveBeenCalledWith(
    expect.objectContaining({ questions: [LAUNCH_QUESTION], tools: [] }),
  );
  fireEvent.click(screen.getByRole("button", { name: /^Trust and start/u }));

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ withoutTools: ["stats", "lint"] }),
    );
  });
});

it("asks again with the new version when a tool changed while the question was read, and says so", async () => {
  host.prepare.mockResolvedValueOnce(ASKS_TOOLS).mockResolvedValueOnce({
    ...ASKS_TOOLS,
    tools: startTools([{ ...LINT, fingerprint: "lint-two" }]),
  });
  host.trust.mockResolvedValue({ trusted: 1 });
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());
  await answersTools(/^Trust and start/u);

  expect(
    await screen.findByRole("dialog", { name: "Trust 1 tool of this branch?" }),
  ).toHaveTextContent("A file changed, so nothing started.");
  expect(host.create).not.toHaveBeenCalled();
});

it("does not ask when only a secret of a tool is missing", async () => {
  host.prepare.mockResolvedValue({
    ...ASKS_NOTHING,
    tools: startTools([], {
      secrets: [{ name: "API_TOKEN", found: "missing", ready: false }],
    }),
  });
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("gives the prompt back when the screen is left while the host is asked again about a refused flow", async () => {
  const again = Promise.withResolvers<unknown>();
  host.prepare
    .mockResolvedValueOnce({ ...ASKS_NOTHING, flow: "checked" })
    .mockReturnValueOnce(again.promise);
  host.create.mockRejectedValue(new ORPCError("FLOW_START.NOT_TRUSTED"));
  const { prompt } = await openNewTask({ flows: { flows: [CHECKED] } });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.click(launchButton());
  await vi.waitFor(() => {
    expect(host.prepare).toHaveBeenCalledTimes(2);
  });

  pressEscape(await screen.findByRole("textbox", { name: "Prompt" }));
  await screen.findByRole("listbox", { name: "Flows" });
  await act(async () => {
    again.resolve({ ...ASKS_LAUNCH, flow: "checked" });
    await again.promise;
  });

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await vi.waitFor(() => {
    expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
      "/checked the logout",
    );
  });
});

it("asks again when the host refuses a flow whose script changed after the check", async () => {
  host.prepare
    .mockResolvedValueOnce({ ...ASKS_NOTHING, flow: "checked" })
    .mockResolvedValueOnce({ ...ASKS_LAUNCH, flow: "checked" });
  host.create.mockRejectedValue(new ORPCError("FLOW_START.NOT_TRUSTED"));
  const { prompt } = await openNewTask({ flows: { flows: [CHECKED] } });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.click(launchButton());

  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Run the script of this task?",
  );
  expect(host.create).toHaveBeenCalledOnce();
});

it("opens the session of a plain prompt while the flow list still loads, before the host created the task", async () => {
  host.listFlows.mockReturnValue(new Promise(() => undefined));
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt, pathname } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/sessions\//u);
  });
});

it("creates nothing and gives the prompt back when the question of a flow is cancelled", async () => {
  host.prepare.mockResolvedValue({
    refused: null,
    missing: ["jq"],
    missingAgents: [],
    secrets: [],
    tools: null,
    flowTrusts: [],
    signIns: [],
    questions: [],
  });
  const { prompt } = await openNewTask({
    flows: { flows: [CHECKED] },
  });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.click(launchButton());

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(
    "This flow requires a command Verdikt cannot find",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await vi.waitFor(() => {
    expect(screen.getByRole("textbox", { name: "Prompt" })).toHaveTextContent(
      "/checked the logout",
    );
  });
  expect(host.create).not.toHaveBeenCalled();
  expect(host.trust).not.toHaveBeenCalled();
});

it("opens the sign-in page of an MCP server a flow uses, then creates the task once the server is signed in", async () => {
  const linear = { server: "linear", url: "https://mcp.linear.app/mcp" };
  host.prepare
    .mockResolvedValueOnce({
      refused: null,
      missing: [],
      missingAgents: [],
      secrets: [],
      tools: null,
      flowTrusts: [],
      signIns: [{ ...linear, signedIn: false }],
      questions: [],
    })
    .mockResolvedValueOnce({
      refused: null,
      missing: [],
      missingAgents: [],
      secrets: [],
      tools: null,
      flowTrusts: [],
      signIns: [{ ...linear, signedIn: true }],
      questions: [],
    });
  host.signIn.mockResolvedValue({
    state: "opened",
    url: "https://linear.app/oauth/authorize?state=s",
  });
  host.signInSettled.mockResolvedValue({ signedIn: true });
  host.create.mockImplementation((input) =>
    Promise.resolve({
      ...(input as object),
      flowStep: { kind: "step", runId: "run-1", seq: 0 },
    }),
  );
  const opened = vi.spyOn(window, "open").mockReturnValue(null);
  const { prompt, pathname } = await openNewTask({
    flows: { flows: [CHECKED] },
  });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.click(launchButton());

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("needs you to sign in to a server");
  expect(host.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Sign in to linear" }));

  await vi.waitFor(() => {
    expect(pathname()).toMatch(/\/runs\/run-1\/steps\/0$/u);
  });
  expect(host.signIn).toHaveBeenCalledWith(
    expect.objectContaining({
      server: "linear",
      prompt: "/checked the logout",
    }),
  );
  expect(opened).toHaveBeenCalledWith(
    "https://linear.app/oauth/authorize?state=s",
    "_blank",
    "noopener",
  );
});

it("gives the prompt back when the screen is left while a server signs in", async () => {
  const linear = { server: "linear", url: "https://mcp.linear.app/mcp" };
  const checkOf = (signedIn: boolean) => ({
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    flowTrusts: [],
    signIns: [{ ...linear, signedIn }],
    questions: [],
  });
  const settled = Promise.withResolvers<unknown>();
  host.prepare
    .mockResolvedValueOnce(checkOf(false))
    .mockResolvedValueOnce(checkOf(true));
  host.signIn.mockResolvedValue({ state: "opened", url: "https://a.example" });
  host.signInSettled.mockReturnValue(settled.promise);
  vi.spyOn(window, "open").mockReturnValue(null);
  const { prompt, leave } = await openNewTask({ flows: { flows: [CHECKED] } });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.click(launchButton());
  fireEvent.click(
    await screen.findByRole("button", { name: "Sign in to linear" }),
  );
  await vi.waitFor(() => {
    expect(host.signInSettled).toHaveBeenCalledOnce();
  });

  leave();
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
    "/checked the logout",
  );
  await act(async () => {
    settled.resolve({ signedIn: true });
    await settled.promise;
  });

  expect(host.create).not.toHaveBeenCalled();
});

it("opens no sign-in page once the screen was left", async () => {
  const start = Promise.withResolvers<unknown>();
  host.prepare.mockResolvedValue({
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    flowTrusts: [],
    signIns: [
      {
        server: "linear",
        url: "https://mcp.linear.app/mcp",
        signedIn: false,
      },
    ],
    questions: [],
  });
  host.signIn.mockReturnValue(start.promise);
  const opened = vi.spyOn(window, "open").mockReturnValue(null);
  const { prompt, leave } = await openNewTask({ flows: { flows: [CHECKED] } });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.click(launchButton());
  fireEvent.click(
    await screen.findByRole("button", { name: "Sign in to linear" }),
  );
  await vi.waitFor(() => {
    expect(host.signIn).toHaveBeenCalledOnce();
  });

  leave();
  await act(async () => {
    start.resolve({ state: "opened", url: "https://a.example" });
    await start.promise;
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

  expect(opened).not.toHaveBeenCalled();
});

it("says a flow could not be launched even once the screen was left while it was sent", async () => {
  const sent = Promise.withResolvers<unknown>();
  host.prepare.mockResolvedValue({
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    flowTrusts: [],
    signIns: [],
    questions: [],
  });
  host.create.mockReturnValue(sent.promise);
  const { prompt, goHome } = await openNewTask({ flows: { flows: [CHECKED] } });
  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  fireEvent.click(launchButton());
  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });

  await goHome();
  sent.reject(new ORPCError("REPO.GONE", { message: "REPO.GONE" }));

  expect(
    await screen.findByText("Verdikt no longer knows that repository."),
  ).toBeInTheDocument();
});

it("says it needs Claude Code in place of its form when Claude Code is missing, and launches nothing", async () => {
  host.findClaudeCode.mockResolvedValue({ installation: null });
  const { prompt } = await openNewTask();

  expect(
    await screen.findByText(
      "Needs a coding agent, and none is installed on this device.",
    ),
  ).toBeInTheDocument();
  expect(prompt).not.toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "What are we working on?" }),
  ).not.toBeInTheDocument();
  pressConfirm();
  expect(host.create).not.toHaveBeenCalled();
});

it("starts a prompt with Codex when it is alone, and a flow that misses Claude Code names it", async () => {
  host.findClaudeCode.mockImplementation((input) =>
    Promise.resolve({
      installation:
        input?.agent === "codex"
          ? { path: "/usr/local/bin/codex", version: "0.150.0" }
          : null,
    }),
  );
  host.prepare.mockResolvedValue({
    flow: "checked",
    refused: null,
    missing: [],
    missingAgents: [
      {
        id: "claude",
        label: "Claude Code",
        installCommand: "curl -fsSL https://claude.ai/install.sh | bash",
      },
    ],
    secrets: [],
    tools: null,
    flowTrusts: [],
    signIns: [],
    questions: [],
  });
  const { prompt } = await openNewTask({ flows: { flows: [CHECKED] } });
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });

  await screen.findByRole("button", { name: "Permissions: Default" });
  expect(launchButton()).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: /^Agent:/u }),
  ).not.toBeInTheDocument();

  fireEvent.change(prompt, { target: { value: "/checked the logout" } });
  expect(launchButton()).toBeEnabled();
  fireEvent.click(launchButton());

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("needs an agent that is not installed");
  expect(dialog).toHaveTextContent("Claude Code");
  expect(dialog).toHaveTextContent(
    "curl -fsSL https://claude.ai/install.sh | bash",
  );
  expect(host.create).not.toHaveBeenCalled();
});

it("launches nothing without a prompt, its Launch disabled until one is written, or without a repo", async () => {
  const { prompt } = await openNewTask({ repos: { repos: [] } });

  expect(launchButton()).toBeDisabled();
  pressConfirm();
  expect(await screen.findByRole("alert")).toBeVisible();
  fireEvent.change(prompt, { target: { value: "Fix the login" } });
  expect(launchButton()).toBeEnabled();
  fireEvent.click(launchButton());
  pressConfirm();

  expect(host.create).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "Repository: No repository" }),
  ).toBeInTheDocument();
});

it("launches the task in the organisation the screen shows", async () => {
  host.create.mockReturnValue(new Promise(() => undefined));
  const northwind = "0193f5a0-7c1e-7a00-8000-000000000001";
  const { prompt } = await openNewTask({
    preferences: { ...PREFERENCES, currentOrganisation: northwind },
  });
  fireEvent.change(prompt, { target: { value: "Fix the login" } });

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ orgId: northwind }),
    );
  });
});

it("launches with ⌘↵: the task is at the top of the list at once with its first session, the prompt is cleared and the session opens", async () => {
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt, pathname, tasks } = await openNewTask();
  fireEvent.change(prompt, {
    target: { value: "\nFix the login\nIt fails on Safari." },
  });

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  const [input] = host.create.mock.calls[0] ?? [];
  const { id, session } = input as { id: string; session: { id: string } };
  expect(input).toEqual({
    id: expect.stringMatching(UUID_V7),
    prompt: "\nFix the login\nIt fails on Safari.",
    inputs: null,
    repoId: PLATFORM.id,
    orgId: null,
    from: "base",
    startRef: null,
    withoutTools: [],
    askToolsOf: [],
    session: {
      id: expect.stringMatching(UUID_V7),
      agent: "claude",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    },
    labels: [],
  });
  expect(tasks()?.tasks).toEqual([
    {
      id,
      title: "Fix the login",
      pinned: false,
      pickedUp: null,
      orgId: null,
      sessions: [
        {
          id: session.id,
          title: "Fix the login",
          status: "idle",
          markedUnread: false,
          state: "on",
          lastActiveAt: expect.any(String),
          conversationMissing: false,
          agent: "claude",
        },
      ],
      repoName: "platform",
      branch: null,
      worktree: {
        kind: "worktree",
        status: "creating",
        path: null,
        failure: null,
      },
      state: "on",
    },
  ]);
  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${id}/sessions/${session.id}`);
  });
});

it.each([
  { model: "opus", fastMode: true, sent: true },
  { model: "sonnet", fastMode: true, sent: false },
  { model: "opus", fastMode: false, sent: false },
])(
  "starts the first session with the model and the permission mode the user kept, the effort picked for this launch alone, and fast mode only where $model supports it (kept: $fastMode)",
  async ({ model, fastMode, sent }) => {
    host.create.mockReturnValue(new Promise(() => undefined));
    const { prompt } = await openNewTask({
      preferences: {
        ...PREFERENCES,
        model,
        effort: "max",
        permissionMode: "ask",
        fastMode,
      },
    });
    fireEvent.change(prompt, { target: { value: "Fix the login" } });
    openMenu("Effort: Max");
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Low" }));

    pressConfirm();

    await vi.waitFor(() => {
      expect(host.create).toHaveBeenCalledWith(
        expect.objectContaining({
          session: {
            id: expect.stringMatching(UUID_V7),
            agent: "claude",
            model,
            effort: "low",
            permissionMode: "ask",
            fastMode: sent,
          },
        }),
      );
    });
    expect(host.setPreference).not.toHaveBeenCalled();
  },
);

it("holds a prompt longer than 100 000 characters back, and says why", async () => {
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "x".repeat(100_001) } });

  pressConfirm();
  fireEvent.click(launchButton());

  expect(screen.getByRole("alert")).toHaveTextContent(
    "This prompt is too long to start an agent with. Keep it under 100,000 characters, or put the rest in a file.",
  );
  expect(host.create).not.toHaveBeenCalled();
});

it("launches in the repo the user chose, which the host keeps as the last one, from the Launch button", async () => {
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Dark mode" } });
  openMenu("Repository: platform");
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "widget" }));

  expect(
    await screen.findByRole("button", { name: "Repository: widget" }),
  ).toBeInTheDocument();
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "lastRepo",
    value: WIDGET.id,
  });
  fireEvent.click(launchButton());

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: WIDGET.id }),
    );
  });
});

it("takes the task out of the list, says why, comes back to New task and gives the prompt back when the host refuses it", async () => {
  host.create.mockRejectedValue(
    new ORPCError("REPO.GONE", { message: "REPO.GONE" }),
  );
  const { prompt, tasks, pathname } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the login" } });

  pressConfirm();

  expect(
    await screen.findByText("Verdikt no longer knows that repository."),
  ).toBeInTheDocument();
  expect(tasks()?.tasks).toEqual([]);
  await vi.waitFor(() => {
    expect(pathname()).toBe("/new-task");
  });
  expect(await screen.findByRole("textbox", { name: "Prompt" })).toHaveValue(
    "Fix the login",
  );
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
    "Fix the login",
  );
});

it("says the repositories are loading, without offering a repo yet", async () => {
  await openNewTask({ repos: null });

  expect(
    screen.getByRole("button", { name: "Repository: Loading repositories…" }),
  ).toBeInTheDocument();
});

it("says the repositories could not be loaded, and loads them again on demand", async () => {
  host.listRepos.mockRejectedValueOnce(new Error("lost"));
  await openNewTask({ repos: null });
  const menu = await screen.findByRole("button", {
    name: "Repository: Repositories could not be loaded",
  });
  host.listRepos.mockResolvedValue({ repos: [WIDGET] });
  fireEvent.pointerDown(menu, { button: 0, ctrlKey: false });

  fireEvent.click(await screen.findByRole("menuitem", { name: "Try again" }));

  expect(
    await screen.findByRole("button", { name: "Repository: widget" }),
  ).toBeInTheDocument();
});

it("adds a repository from the end of the menu, chooses it, and keeps it as the last one", async () => {
  const docs = {
    id: "0190a4c0-0000-7000-8000-0000000000cc",
    name: "docs",
    firstName: "grace",
    root: "/code/docs",
    startBranch: null,
  };
  host.add.mockResolvedValue(docs);
  host.listRepos.mockResolvedValue({ repos: [docs, PLATFORM, WIDGET] });
  const { repos } = await openNewTask();
  openMenu("Repository: platform");

  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Add a repository…" }),
  );

  expect(
    await screen.findByRole("button", { name: "Repository: docs" }),
  ).toBeInTheDocument();
  expect(repos()?.repos.map((repo) => repo.name)).toEqual([
    "docs",
    "platform",
    "widget",
  ]);
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "lastRepo",
    value: docs.id,
  });
});

it("says a folder that is not a repository was refused, and keeps the repo chosen", async () => {
  host.add.mockRejectedValue(
    new ORPCError("REPO.NOT_A_REPOSITORY", {
      message: "REPO.NOT_A_REPOSITORY",
    }),
  );
  await openNewTask();
  openMenu("Repository: platform");

  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Add a repository…" }),
  );

  expect(
    await screen.findByText("That folder is not in a git repository."),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Repository: platform" }),
  ).toBeInTheDocument();
});

it("changes nothing when the folder picker is cancelled", async () => {
  host.add.mockResolvedValue(null);
  const { repos } = await openNewTask();
  openMenu("Repository: platform");

  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Add a repository…" }),
  );

  await vi.waitFor(() => {
    expect(host.add).toHaveBeenCalledOnce();
  });
  expect(repos()?.repos).toEqual([PLATFORM, WIDGET]);
});

it("proposes the last repo the host kept, marked Last used", async () => {
  await openNewTask({
    preferences: { ...PREFERENCES, lastRepo: WIDGET.id },
  });
  openMenu("Repository: widget");

  const widget = await screen.findByRole("menuitemradio", {
    name: /^widget/u,
  });
  expect(widget).toHaveTextContent("widgetLast used");
  expect(widget).toBeChecked();
  expect(
    screen.getByRole("menuitemradio", { name: "platform" }),
  ).not.toBeChecked();
});

it("chooses no other repository in place of one that was disconnected, and launches in the one the user picks", async () => {
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask({
    preferences: {
      ...PREFERENCES,
      lastRepo: "0190a4c0-0000-7000-8000-0000000000ff",
    },
  });
  fireEvent.change(prompt, { target: { value: "Dark mode" } });

  fireEvent.click(launchButton());
  expect(host.create).not.toHaveBeenCalled();

  openMenu("Repository: No repository");
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "widget" }));
  await screen.findByRole("button", { name: "Repository: widget" });
  fireEvent.click(launchButton());

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: WIDGET.id }),
    );
  });
});

it("shows the model, the effort and the permission mode the host kept", async () => {
  await openNewTask({
    preferences: {
      ...PREFERENCES,
      model: "sonnet",
      effort: "max",
      permissionMode: "accept-edits",
    },
  });

  expect(
    screen.getByRole("button", { name: "Model: Sonnet" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Effort: Max" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Permissions: Accept edits" }),
  ).toBeInTheDocument();
});

it("shows a kept model the page does not list by its own id, checked, and still offers the others", async () => {
  await openNewTask({
    preferences: { ...PREFERENCES, model: "claude-opus-5-5" },
  });
  openMenu("Model: claude-opus-5-5");

  await screen.findByRole("menu");
  expect(
    screen
      .getAllByRole("menuitemradio")
      .map((item) => [item.textContent, item.getAttribute("aria-checked")]),
  ).toEqual([
    ["FableFor the hardest tasks", "false"],
    ["OpusFor complex tasks", "false"],
    ["SonnetFast and capable", "false"],
    ["HaikuFastest, for small tasks", "false"],
    ["claude-opus-5-5", "true"],
  ]);
});

it("lists the five permission modes with their descriptions, the kept one checked", async () => {
  await openNewTask();
  openMenu("Permissions: Default");

  const menu = await screen.findByRole("menu");
  expect(menu).toHaveTextContent(/^Permissions/u);
  expect(
    screen
      .getAllByRole("menuitemradio")
      .map((item) => [item.textContent, item.getAttribute("aria-checked")]),
  ).toEqual([
    ["DefaultYour Claude Code settings", "true"],
    ["AskAsks before edits and commands", "false"],
    ["Accept editsEdits without asking, asks for commands", "false"],
    ["AutoAsks only for risky actions", "false"],
    ["Full accessNever asks", "false"],
  ]);
});

it("keeps a permission mode the user picks, and shows it at once", async () => {
  const { preferences } = await openNewTask();
  openMenu("Permissions: Default");

  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: /^Full access/u }),
  );

  expect(
    await screen.findByRole("button", { name: "Permissions: Full access" }),
  ).toBeInTheDocument();
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "permissionMode",
    value: "full-access",
  });
  expect(preferences()?.permissionMode).toBe("full-access");
});

it("goes back to the mode the host kept, and says so, when it refuses the one picked", async () => {
  host.setPreference.mockRejectedValue(new Error("lost"));
  await openNewTask();
  openMenu("Permissions: Default");

  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^Ask/u }));

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Permissions: Default" }),
  ).toBeInTheDocument();
});

it("says the choices are loading while the host has not answered, and offers to load them again when it failed", async () => {
  host.getPreferences.mockRejectedValue(new Error("lost"));
  await openNewTask({ preferences: null });
  const menu = await screen.findByRole("button", {
    name: "Model: Could not be loaded",
  });
  host.getPreferences.mockResolvedValue(PREFERENCES);
  fireEvent.pointerDown(menu, { button: 0, ctrlKey: false });

  fireEvent.click(await screen.findByRole("menuitem", { name: "Try again" }));

  expect(
    await screen.findByRole("button", { name: "Model: Opus" }),
  ).toBeInTheDocument();
});

it("keeps the draft as it is typed, and empties it with the launch", async () => {
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();

  fireEvent.change(prompt, { target: { value: "Fix the" } });
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
    "Fix the",
  );
  fireEvent.change(prompt, { target: { value: "Fix the login" } });
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
    "Fix the login",
  );

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBeNull();
});

it("comes back with the draft it left", async () => {
  const first = await openNewTask();
  fireEvent.change(first.prompt, { target: { value: "Half a thought" } });
  first.leave();

  const { prompt } = await openNewTask({ draft: "kept" });

  expect(prompt).toHaveValue("Half a thought");
});

it.each(["", "Fix the login"])(
  "comes back to the list with Esc, with %j in the prompt",
  async (typed) => {
    const { prompt, pathname, search } = await openNewTask();
    fireEvent.change(prompt, { target: { value: typed } });

    pressEscape(prompt);

    expect(
      await screen.findByRole("listbox", { name: "Flows" }),
    ).toBeInTheDocument();
    expect(pathname()).toBe("/new-task");
    expect(search()).toMatchObject({ flow: "", pick: "none" });
  },
);

it("closes an open menu with Esc and stays on New task", async () => {
  const { pathname, search } = await openNewTask();
  openMenu("Model: Opus");

  pressEscape(await screen.findByRole("menu"));

  await vi.waitFor(() => {
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
  expect(pathname()).toBe("/new-task");
  expect(search()).toMatchObject({ flow: "none" });
});

it("gives the focus back to the menu button once a choice closed its menu", async () => {
  await openNewTask();
  openMenu("Effort: High");

  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^Max/u }));

  await vi.waitFor(() => {
    expect(screen.getByRole("button", { name: /^Effort: /u })).toHaveFocus();
  });
});

it("keeps a menu open when it is opened again right after a choice closed it", async () => {
  await openNewTask();
  openMenu("Effort: High");

  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^Max/u }));
  openMenu(/^Effort: /u);
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

  expect(screen.getByRole("menu")).toBeInTheDocument();
  expect(screen.getByRole("menu")).toHaveFocus();
});

function playMenuAnimations(): void {
  const computed = window.getComputedStyle.bind(window);
  const spy = vi.spyOn(window, "getComputedStyle");
  onTestFinished(() => {
    spy.mockRestore();
  });
  spy.mockImplementation((element) => {
    const style = computed(element);
    if (
      !(element instanceof HTMLElement) ||
      element.getAttribute("data-slot") !== "dropdown-menu-content"
    ) {
      return style;
    }
    return new Proxy(style, {
      get: (target, property) => {
        if (property === "animationName") {
          return element.getAttribute("data-state") === "closed"
            ? "exit"
            : "enter";
        }
        const value: unknown = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  });
}

it("opens a menu again when its button is pressed while the menu still plays its closing animation", async () => {
  playMenuAnimations();
  await openNewTask();
  openMenu("Effort: High");
  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^Max/u }));
  expect(screen.getByRole("menu")).toHaveAttribute("data-state", "closed");

  openMenu(/^Effort: /u);

  expect(screen.getByRole("button", { name: /^Effort: /u })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  expect(screen.getByRole("menu")).toHaveAttribute("data-state", "open");
});

it("closes an open menu when its button is pressed again", async () => {
  await openNewTask();
  openMenu("Effort: High");
  expect(await screen.findByRole("menu")).toBeInTheDocument();

  openMenu("Effort: High");

  expect(screen.getByRole("button", { name: "Effort: High" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});

it("launches with ⌘↵ while a menu button has the focus, instead of opening its menu", async () => {
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the login" } });
  const repository = screen.getByRole("button", {
    name: "Repository: platform",
  });

  fireEvent.keyDown(repository, { key: "Enter", code: "Enter", metaKey: true });

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});

function skillNames(): string[] {
  return screen
    .getAllByRole("option")
    .map((option) => option.textContent ?? "");
}

it("lists the skills of the chosen repo from what is loaded, without asking the host on opening", async () => {
  const { prompt } = await openNewTask();
  expect(host.listSkills).not.toHaveBeenCalled();

  fireEvent.change(prompt, { target: { value: "/" } });

  expect(screen.getByRole("listbox", { name: "Skills" })).toBeInTheDocument();
  expect(skillNames()).toEqual([
    "/code-reviewReview a branch.",
    "/create-planWrite a phased plan.",
    "/tdd",
  ]);
  expect(host.listSkills).toHaveBeenCalledWith({
    repoId: PLATFORM.id,
    agent: "claude",
    startRef: null,
    taskId: null,
  });
});

it("launches with ⌘↵ while the skill list is open", async () => {
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt, pathname } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix it with /cr" } });
  expect(screen.getByRole("listbox", { name: "Skills" })).toBeInTheDocument();

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "Fix it with /cr" }),
    );
  });
  expect(pathname()).toMatch(/^\/tasks\//u);
});

it("closes the skill list with Esc and stays on New task", async () => {
  const { prompt, pathname } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "/" } });

  pressEscape(prompt);

  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(pathname()).toBe("/new-task");
});

it("lists no skill without a repo", async () => {
  const { prompt } = await openNewTask({ repos: { repos: [] } });

  fireEvent.change(prompt, { target: { value: "/" } });

  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  expect(host.listSkills).not.toHaveBeenCalled();
});

function dropFiles(
  on: HTMLElement,
  pathByName: Record<string, string | null>,
): void {
  Reflect.set(window, DESKTOP_GLOBAL, {
    platform: "darwin",
    versions: { electron: "0", chrome: "0", node: "0" },
    pathOfFile: (file: File) => pathByName[file.name] ?? null,
  });
  fireEvent.drop(on, {
    dataTransfer: {
      types: ["Files"],
      files: Object.keys(pathByName).map((name) => new File(["x"], name)),
    },
  });
}

it("keeps the path of a dropped file in the draft", async () => {
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Read" } });

  dropFiles(prompt, { "dropped.md": "/Users/me/dropped.md" });

  expect(prompt).toHaveValue("Read /Users/me/dropped.md ");
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
    "Read /Users/me/dropped.md ",
  );
});

it("says a dropped item has no path on this device, and keeps the draft", async () => {
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Read" } });

  dropFiles(prompt, { "image.png": null });

  expect(
    await screen.findByText("That item has no path on this device."),
  ).toBeInTheDocument();
  expect(prompt).toHaveValue("Read");
});

it("inserts the dropped files that have a path, and says one item had none", async () => {
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Read" } });

  dropFiles(prompt, {
    "dropped.md": "/Users/me/dropped.md",
    "image.png": null,
  });

  expect(
    await screen.findByText("That item has no path on this device."),
  ).toBeInTheDocument();
  expect(prompt).toHaveValue("Read /Users/me/dropped.md ");
});

const TRUST_QUESTION = "Let /fetch-videos trust its tools?";
const ASKS_FLOW = {
  ...ASKS_TOOLS,
  flowTrusts: [flowTrust({ flow: "fetch-videos", tools: ["stats", "lint"] })],
};

async function launches(check: typeof ASKS_FLOW): Promise<void> {
  host.prepare.mockResolvedValue(check);
  host.create.mockReturnValue(new Promise(() => undefined));
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix the logout" } });
  fireEvent.click(launchButton());
  await screen.findByRole("dialog", { name: TRUST_QUESTION });
}

it("trusts the flow and none of its tools by themselves, then starts", async () => {
  host.trust.mockResolvedValue({ trusted: 1 });
  await launches(ASKS_FLOW);
  await answersTools(/^Trust and start/u);

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ withoutTools: [], askToolsOf: [] }),
    );
  });
  expect(host.trust).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      questions: [],
      tools: [],
      flowTrusts: [{ flow: "fetch-videos", fingerprint: "fetch-videos-one" }],
    }),
  );
});

it("asks about the tools in the same window when the flow may not trust them, and tells the host", async () => {
  host.trust.mockResolvedValueOnce({ trusted: 0 });
  host.trust.mockResolvedValueOnce({ trusted: 2 });
  await launches(ASKS_FLOW);
  await answersTools("Ask me for its tools");

  const tools = { name: "Trust 2 tools of this branch?" };
  expect(await screen.findByRole("dialog", tools)).toBeVisible();
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  expect(host.prepare).toHaveBeenCalledOnce();
  expect(host.trust).not.toHaveBeenCalled();
  await answersTools(/^Trust and start/u);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "A file changed, so nothing started.",
  );
  expect(screen.getByRole("dialog", tools)).toBeVisible();
  await answersTools(/^Trust and start/u);
  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ askToolsOf: ["fetch-videos"] }),
    );
  });
  expect(host.trust).toHaveBeenLastCalledWith(
    expect.objectContaining({ tools: SHOWN, flowTrusts: [] }),
  );
});

it("starts at once when the flow may not trust its tools and none is new", async () => {
  await launches({ ...ASKS_FLOW, tools: startTools([]) });
  await answersTools("Ask me for its tools");

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ askToolsOf: ["fetch-videos"] }),
    );
  });
  expect(host.trust).not.toHaveBeenCalled();
});

it("creates nothing when the question about the flow is cancelled", async () => {
  await launches(ASKS_FLOW);
  await answersTools("Cancel");
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.create).not.toHaveBeenCalled();
  expect(host.trust).not.toHaveBeenCalled();
});

const CODEX_MODELS: AgentModels = {
  complete: true,
  hooksOff: false,
  models: [
    {
      value: "default",
      displayName: "Default",
      description: null,
      effortLevels: ["low", "medium", "high"],
      supportsFastMode: false,
      isDefault: true,
      disabled: false,
      version: null,
      older: false,
      resolvedModel: null,
    },
  ],
};

function findBothAgents(): void {
  host.findClaudeCode.mockImplementation((input) =>
    Promise.resolve({
      installation: { path: `/bin/${input?.agent ?? ""}`, version: "1.0.0" },
    }),
  );
}

it("offers the agents once two are installed, and keeps the choices of each apart", async () => {
  findBothAgents();
  host.create.mockReturnValue(new Promise(() => undefined));
  host.listModels.mockResolvedValue(CODEX_MODELS);
  const { prompt } = await openNewTask({
    preferences: { ...PREFERENCES, model: "opus", effort: "high" },
  });
  fireEvent.change(prompt, { target: { value: "Fix the login" } });

  await screen.findByRole("button", { name: "Agent: Claude Code" });
  openMenu("Agent: Claude Code");
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Codex" }));
  await vi.waitFor(() => {
    expect(host.setPreference).toHaveBeenCalledWith({
      name: "agent",
      value: "codex",
    });
  });

  await screen.findByRole("button", { name: "Agent: Codex" });
  await screen.findByRole("button", { name: "Model: Default" });
  openMenu("Permissions: Default");
  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^Ask/u }));
  await vi.waitFor(() => {
    expect(host.setPreference).toHaveBeenCalledWith({
      name: "agentChoices",
      value: {
        codex: {
          model: "default",
          effort: null,
          permissionMode: "ask",
          fastMode: false,
        },
      },
    });
  });

  pressConfirm();
  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({
        session: {
          id: expect.stringMatching(UUID_V7),
          agent: "codex",
          model: "default",
          effort: "high",
          permissionMode: "ask",
          fastMode: false,
        },
      }),
    );
  });
});

it("runs a flow with the agent of the flows whatever the chosen agent, and says so", async () => {
  findBothAgents();
  const { prompt } = await openNewTask({
    preferences: { ...PREFERENCES, agent: "codex" },
    flows: { flows: [CHECKED] },
  });
  await screen.findByRole("button", { name: "Agent: Codex" });

  fireEvent.change(prompt, { target: { value: "/checked the logout" } });

  expect(
    await screen.findByText(
      "This flow runs with Claude Code. Its steps can name another agent.",
    ),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /^Agent:/u }),
  ).not.toBeInTheDocument();
});

it("proposes the default agent when the one picked last is gone", async () => {
  host.create.mockReturnValue(new Promise(() => undefined));
  host.findClaudeCode.mockImplementation((input) =>
    Promise.resolve({
      installation:
        input?.agent === "claude"
          ? { path: "/bin/claude", version: "2.4.1" }
          : null,
    }),
  );
  const { prompt } = await openNewTask({
    preferences: { ...PREFERENCES, agent: "codex" },
  });
  fireEvent.change(prompt, { target: { value: "Fix the login" } });

  await vi.waitFor(() => {
    expect(launchButton()).toBeEnabled();
  });
  expect(screen.queryByText(/^Needs Codex/u)).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /^Agent:/u }),
  ).not.toBeInTheDocument();
  fireEvent.click(launchButton());

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({
        session: expect.objectContaining({ agent: CLAUDE.id }),
      }),
    );
  });
});

it("never hands a slash prompt to another agent while the flows are not read", async () => {
  findBothAgents();
  const { prompt } = await openNewTask({
    preferences: { ...PREFERENCES, agent: "codex" },
  });
  await screen.findByRole("button", { name: "Agent: Codex" });

  fireEvent.change(prompt, { target: { value: "/review the login" } });
  pressConfirm();

  expect(screen.getByRole("button", { name: "Agent: Codex" })).toBeVisible();
  expect(host.create).not.toHaveBeenCalled();
});

it("lists the skills of the chosen agent with its own sign, and turns the calls already typed into it", async () => {
  findBothAgents();
  host.listModels.mockResolvedValue(CODEX_MODELS);
  host.listSkills.mockResolvedValue({
    skills: [
      { name: "tdd", description: null, level: "project" },
      { name: "polish", description: "Of Codex.", level: "personal" },
    ],
    outranked: [],
    folders: { project: [], personal: [] },
  });
  const { prompt } = await openNewTask();
  fireEvent.change(prompt, { target: { value: "Fix it with /tdd in /tmp" } });

  await screen.findByRole("button", { name: "Agent: Claude Code" });
  openMenu("Agent: Claude Code");
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Codex" }));

  await screen.findByRole("button", { name: "Agent: Codex" });
  expect(prompt).toHaveValue("Fix it with $tdd in /tmp");
  await vi.waitFor(() => {
    expect(host.listSkills).toHaveBeenCalledWith({
      repoId: PLATFORM.id,
      agent: "codex",
      startRef: null,
      taskId: null,
    });
  });
  act(() => {
    prompt.focus();
  });
  fireEvent.change(prompt, { target: { value: "Then /" } });
  await screen.findByRole("listbox", { name: "Skills" });
  expect(skillNames()).toEqual(["$tdd", "$polishOf Codex."]);
  fireEvent.click(screen.getByRole("option", { name: /polish/u }));
  expect(prompt).toHaveValue("Then $polish ");
});

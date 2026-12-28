import { ORPCError } from "@orpc/client";
import type {
  AgentModels,
  FlowDetail,
  FlowSummary,
  Preferences,
  TaskList,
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
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CLAUDE } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewTaskContainer } from "~/features/new-task/new-task.container";
import { useFlowFillActions } from "~/features/new-task/stores/flow-fills";
import { agentModelsQuery } from "~/lib/agent-queries";
import {
  flowListQuery,
  flowQuery,
  preferencesQuery,
  repoListQuery,
  skillListQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { validateNewTaskSearch } from "~/lib/new-task-search";

const host = vi.hoisted(() => ({
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  prepare: vi.fn<(input: unknown) => Promise<unknown>>(),
  trust: vi.fn<(input: unknown) => Promise<unknown>>(),
  runStep: vi.fn<(input: unknown) => Promise<unknown>>(),
  pending: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: { list: () => host.pending(), create: host.create },
    repo: { list: () => host.pending() },
    preference: { get: () => host.pending(), set: () => host.pending() },
    skill: { list: () => host.pending() },
    script: { step: () => Promise.resolve(null) },
    agentProvider: { find: () => host.pending(), models: () => host.pending() },
    flow: {
      list: () => host.pending(),
      groups: () => host.pending(),
      get: () => host.pending(),
      taskRuns: () => Promise.resolve({ runs: [] }),
      runStep: host.runStep,
      prepare: host.prepare,
      trust: host.trust,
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
  complete: true,
  hooksOff: false,
  models: [
    {
      value: "opus",
      displayName: "Opus",
      description: null,
      effortLevels: ["high"],
      supportsFastMode: false,
      isDefault: true,
      disabled: false,
      version: null,
      older: false,
      resolvedModel: null,
    },
  ],
};
const SHIP_ID = "project:/code/platform:ship";
const SHIP_SUMMARY: FlowSummary = {
  id: SHIP_ID,
  token: "/ship",
  name: "ship",
  description: "Plan, build, then open the PR.",
  level: "project",
  repoPath: "/code/platform",
  stepCount: 2,
  launchAsk: "inputs",
  inputs: [
    {
      name: "goal",
      types: ["prompt"],
      required: true,
      default: null,
      label: "Goal",
      description: null,
      options: [],
      many: false,
      min: null,
      max: null,
      suggests: false,
      strict: false,
      secret: false,
      items: null,
      budget: null,
    },
  ],
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
};
const SHIP: FlowDetail = {
  ...SHIP_SUMMARY,
  deletable: false,
  source: null,
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  modelsAsked: [],
  defaults: { model: null, effort: null, permissions: null, trustTools: false },
  agents: ["claude"],
  problemDetail: null,
  notReadyIn: [],
  localChanges: null,
  steps: [
    {
      id: "plan",
      kind: "skill",
      next: [{ answer: null, to: "build" }],
      skill: "plan",
      args: null,
      description: null,
      transition: "goes-on",
      model: null,
      effort: null,
      problem: null,
      place: null,
      takesLaunchText: false,
      agent: null,
      with: null,
      arguments: null,
      tools: [],
      confirm: false,
    },
    {
      id: "build",
      kind: "skill",
      next: [{ answer: null, to: null }],
      skill: "build",
      args: null,
      description: null,
      transition: "waits",
      model: null,
      effort: null,
      problem: null,
      place: null,
      takesLaunchText: false,
      agent: null,
      with: null,
      arguments: null,
      tools: [],
      confirm: false,
    },
  ],
};

const ASKS_NOTHING = {
  flow: "ship",
  refused: null,
  missing: [],
  missingAgents: [],
  secrets: [],
  tools: null,
  signIns: [],
  flowTrusts: [],
  questions: [],
};
const ASKS_LAUNCH = {
  ...ASKS_NOTHING,
  questions: [
    {
      role: "flow",
      level: "project",
      root: "/code/platform",
      startBranch: null,
      script: "scripts/check.sh",
      reason: "new",
      fingerprint: "abc",
      content: "#!/bin/sh\nexit 0\n",
      diff: null,
    },
  ],
};
const NO_VALUES: Pick<FlowDetail, "launchAsk" | "inputs"> = {
  launchAsk: "nothing",
  inputs: [],
};
const FIRST_STEP = { kind: "step", runId: "run-1", seq: 0 };
const AT_FORM = `/new-task?flow=${encodeURIComponent(SHIP_ID)}`;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const call of Object.values(host)) call.mockReset();
  host.pending.mockReturnValue(new Promise(() => undefined));
  host.prepare.mockResolvedValue(ASKS_NOTHING);
  host.runStep.mockResolvedValue(null);
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function openNewTask({
  at = AT_FORM,
  flow = {},
}: { at?: string; flow?: Partial<FlowDetail> } = {}) {
  const { clear } = renderHook(useFlowFillActions).result.current;
  act(() => {
    clear(SHIP_ID);
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const detail = { ...SHIP, ...flow };
  queryClient.setQueryData(repoListQuery().queryKey, { repos: [PLATFORM] });
  queryClient.setQueryData(preferencesQuery().queryKey, PREFERENCES);
  queryClient.setQueryData(skillListQuery(PLATFORM.id).queryKey, {
    skills: [],
    outranked: [],
    folders: { project: [], personal: [] },
  });
  queryClient.setQueryData(agentModelsQuery(CLAUDE.id).queryKey, MODELS);
  queryClient.setQueryData(flowListQuery(PLATFORM.id).queryKey, {
    flows: [
      { ...SHIP_SUMMARY, launchAsk: detail.launchAsk, inputs: detail.inputs },
    ],
  });
  queryClient.setQueryData(flowQuery(SHIP_ID).queryKey, detail);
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
  const page = (path: string, text: string) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: () => <p>{text}</p>,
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
      page("/tasks/$taskId", "Task page"),
      page("/tasks/$taskId/sessions/$sessionId", "Session page"),
      page("/tasks/$taskId/runs/$runId/steps/$seq", "Step page"),
      page("/board", "Board page"),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    tasks: () =>
      queryClient.getQueryData<TaskList>(taskListQuery().queryKey)?.tasks,
    path: () => router.state.location.pathname,
    goTo: (href: string) => act(() => router.navigate({ href })),
    goBack: async () => {
      act(() => {
        router.history.back();
      });
      await vi.waitFor(() => {
        expect(router.state.status).toBe("idle");
      });
    },
  };
}

function creating() {
  const created = Promise.withResolvers<unknown>();
  host.create.mockReturnValue(created.promise);
  return created;
}

async function fillGoal(goal: string): Promise<void> {
  fireEvent.change(await screen.findByLabelText(/^Goal/u), {
    target: { value: goal },
  });
}

async function launch(): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: /^Launch/u }));
}

it("opens the page of the task while the host makes it, then its first step in place of that page", async () => {
  const created = creating();
  const view = openNewTask();
  await fillGoal("Fix the login");

  await launch();

  expect(await screen.findByText("Task page")).toBeVisible();
  const [task] = view.tasks() ?? [];
  expect(view.path()).toBe(`/tasks/${task?.id ?? ""}`);
  expect(task).toMatchObject({
    repoName: "platform",
    worktree: { kind: "worktree", status: "creating" },
  });

  created.resolve({ flowStep: FIRST_STEP });

  expect(await screen.findByText("Step page")).toBeVisible();
  expect(view.path()).toBe(`/tasks/${task?.id ?? ""}/runs/run-1/steps/0`);
  await view.goBack();
  expect(view.path()).toBe("/new-task");
});

it("opens the session of a flow that starts with one", async () => {
  host.create.mockResolvedValue({
    flowStep: { kind: "session", sessionId: "session-1" },
  });
  const view = openNewTask();
  await fillGoal("Fix the login");

  await launch();

  expect(await screen.findByText("Session page")).toBeVisible();
  expect(view.path()).toMatch(/\/sessions\/session-1$/u);
});

it("stays on the page of the task until the first step is read, so no loading page shows", async () => {
  const read = Promise.withResolvers<unknown>();
  host.runStep.mockReturnValue(read.promise);
  host.create.mockResolvedValue({ flowStep: FIRST_STEP });
  const view = openNewTask();
  await fillGoal("Fix the login");

  await launch();
  await vi.waitFor(() => {
    expect(host.runStep).toHaveBeenCalledWith({ runId: "run-1", seq: 0 });
  });

  expect(await screen.findByText("Task page")).toBeVisible();
  read.resolve(null);
  expect(await screen.findByText("Step page")).toBeVisible();
  expect(view.path()).toMatch(/\/steps\/0$/u);
});

it("leaves the user where they went while the task was made", async () => {
  const created = creating();
  const view = openNewTask();
  await fillGoal("Fix the login");
  await launch();
  await screen.findByText("Task page");
  await view.goTo("/board");

  await act(async () => {
    created.resolve({ flowStep: FIRST_STEP });
    await created.promise;
  });

  expect(screen.getByText("Board page")).toBeVisible();
  expect(view.path()).toBe("/board");
  expect(host.runStep).not.toHaveBeenCalled();
});

it("leaves the user where they went while the first step was read", async () => {
  const read = Promise.withResolvers<unknown>();
  host.runStep.mockReturnValue(read.promise);
  host.create.mockResolvedValue({ flowStep: FIRST_STEP });
  const view = openNewTask();
  await fillGoal("Fix the login");
  await launch();
  await vi.waitFor(() => {
    expect(host.runStep).toHaveBeenCalled();
  });
  await view.goTo("/board");

  await act(async () => {
    read.resolve(null);
    await read.promise;
  });

  expect(view.path()).toBe("/board");
});

it("comes back to the form with its fields filled when the launch is refused, and leaves no task behind", async () => {
  const created = creating();
  const view = openNewTask();
  await fillGoal("Fix the login");
  await launch();
  await screen.findByText("Task page");

  created.reject(new ORPCError("REPO.GONE", { message: "REPO.GONE" }));

  expect(await screen.findByLabelText(/^Goal/u)).toHaveValue("Fix the login");
  expect(
    await screen.findByText("Verdikt no longer knows that repository."),
  ).toBeInTheDocument();
  expect(view.tasks()).toEqual([]);
});

it("says a launch was refused without taking the user away from where they went", async () => {
  const created = creating();
  const view = openNewTask();
  await fillGoal("Fix the login");
  await launch();
  await screen.findByText("Task page");
  await view.goTo("/board");

  created.reject(new ORPCError("REPO.GONE", { message: "REPO.GONE" }));

  expect(
    await screen.findByText("Verdikt no longer knows that repository."),
  ).toBeInTheDocument();
  expect(view.path()).toBe("/board");
  expect(view.tasks()).toEqual([]);
  await view.goTo(AT_FORM);
  expect(await screen.findByLabelText(/^Goal/u)).toHaveValue("Fix the login");
});

it("comes back from the session of a task whose launch is refused, since that task is gone", async () => {
  const created = creating();
  const view = openNewTask();
  await fillGoal("Fix the login");
  await launch();
  await screen.findByText("Task page");
  await view.goTo(`${view.path()}/sessions/session-1`);
  await screen.findByText("Session page");

  created.reject(new ORPCError("REPO.GONE", { message: "REPO.GONE" }));

  expect(await screen.findByLabelText(/^Goal/u)).toHaveValue("Fix the login");
});

it("shows no secret typed after the command in the title of the task being made", async () => {
  creating();
  const [goal] = SHIP.inputs;
  if (goal === undefined) throw new Error("no goal");
  const view = openNewTask({
    at: "/new-task?flow=none",
    flow: { inputs: [{ ...goal, secret: true }] },
  });
  fireEvent.change(await screen.findByRole("textbox", { name: "Prompt" }), {
    target: { value: "/ship s3cret" },
  });

  await launch();

  await screen.findByText("Task page");
  expect(view.tasks()).toMatchObject([
    { title: "/ship", sessions: [{ title: "/ship" }] },
  ]);
});

it("launches nothing else while a refused launch is checked again", async () => {
  const again = Promise.withResolvers<unknown>();
  host.prepare
    .mockResolvedValueOnce(ASKS_NOTHING)
    .mockReturnValueOnce(again.promise);
  host.create.mockRejectedValue(new ORPCError("FLOW_START.NOT_TRUSTED"));
  openNewTask();
  await fillGoal("Fix the login");
  await launch();
  await vi.waitFor(() => {
    expect(host.prepare).toHaveBeenCalledTimes(2);
  });

  await launch();
  await act(async () => {
    again.resolve(ASKS_LAUNCH);
    await again.promise;
  });

  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(host.prepare).toHaveBeenCalledTimes(2);
  expect(host.create).toHaveBeenCalledOnce();
  await launch();
  await vi.waitFor(() => {
    expect(host.prepare).toHaveBeenCalledTimes(3);
  });
});

it("comes back to the list on the flow launched from it when the launch is refused", async () => {
  host.create.mockRejectedValue(
    new ORPCError("REPO.GONE", { message: "REPO.GONE" }),
  );
  openNewTask({ at: "/new-task", flow: NO_VALUES });

  await launch();

  await screen.findByText("Verdikt no longer knows that repository.");
  expect(
    await screen.findByRole("option", { name: /^\/ship/u }),
  ).toHaveAttribute("aria-selected", "true");
});

it("empties the form once the flow is launched, but not what was typed for the next one meanwhile", async () => {
  const created = creating();
  const view = openNewTask();
  await fillGoal("Fix the login");
  await launch();
  await screen.findByText("Task page");
  await view.goTo(AT_FORM);
  await fillGoal("Fix the footer");

  await act(async () => {
    created.resolve({ flowStep: FIRST_STEP });
    await created.promise;
  });

  expect(screen.getByLabelText(/^Goal/u)).toHaveValue("Fix the footer");
  host.create.mockResolvedValue({ flowStep: FIRST_STEP });
  await launch();
  await screen.findByText("Step page");
  await view.goTo(AT_FORM);
  expect(await screen.findByLabelText(/^Goal/u)).toHaveValue("");
});

it("asks on New task when a script changed after the check, then launches once trusted", async () => {
  host.prepare
    .mockResolvedValueOnce(ASKS_NOTHING)
    .mockResolvedValueOnce(ASKS_LAUNCH);
  host.trust.mockResolvedValue({ trusted: 1 });
  host.create
    .mockRejectedValueOnce(new ORPCError("FLOW_START.NOT_TRUSTED"))
    .mockResolvedValueOnce({ flowStep: FIRST_STEP });
  const view = openNewTask();
  await fillGoal("Fix the login");
  await launch();

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toBeVisible();
  expect(view.path()).toBe("/new-task");
  expect(view.tasks()).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: /Trust and start/u }));

  expect(await screen.findByText("Step page")).toBeVisible();
  expect(host.create).toHaveBeenCalledTimes(2);
});

it("keeps the fields when the question that came back is cancelled", async () => {
  host.prepare
    .mockResolvedValueOnce(ASKS_NOTHING)
    .mockResolvedValueOnce(ASKS_LAUNCH);
  host.create.mockRejectedValue(new ORPCError("FLOW_START.NOT_TRUSTED"));
  openNewTask();
  await fillGoal("Fix the login");
  await launch();

  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

  expect(await screen.findByLabelText(/^Goal/u)).toHaveValue("Fix the login");
  expect(host.create).toHaveBeenCalledOnce();
});

it("makes no worktree known for a flow that runs in the checkout", async () => {
  creating();
  const view = openNewTask({ flow: { onCheckout: true } });
  await fillGoal("Fix the login");

  await launch();

  await screen.findByText("Task page");
  expect(view.tasks()).toMatchObject([{ worktree: { kind: "checkout" } }]);
});

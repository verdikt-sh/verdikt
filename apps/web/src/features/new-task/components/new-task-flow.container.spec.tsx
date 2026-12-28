import type {
  AgentModels,
  FlowDetail,
  FlowSummary,
  Preferences,
  Repo,
  Skill,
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
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { CLAUDE, AGENTS } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewTaskContainer } from "~/features/new-task/new-task.container";
import { useFlowFillActions } from "~/features/new-task/stores/flow-fills";
import { agentModelsQuery, agentsQuery } from "~/lib/agent-queries";
import {
  flowGroupsQuery,
  flowListQuery,
  flowQuery,
  preferencesQuery,
  repoListQuery,
  skillListQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { NO_FLOW, validateNewTaskSearch } from "~/lib/new-task-search";
import { AT_DEFAULT, startAskAt } from "~/lib/start-ask";

const host = vi.hoisted(() => ({
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  prepare: vi.fn<(input: unknown) => Promise<unknown>>(),
  pending: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: { list: () => host.pending(), create: host.create },
    repo: { list: () => host.pending(), add: () => host.pending() },
    preference: { get: () => host.pending(), set: () => host.pending() },
    skill: { list: () => host.pending() },
    agentProvider: { find: () => host.pending(), models: () => host.pending() },
    flow: {
      list: () => host.pending(),
      get: () => host.pending(),
      prepare: host.prepare,
      trust: () => host.pending(),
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
const RETITLE: Skill = {
  name: "retitle",
  description: "Change the page title.",
  level: "project",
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
  notReadyIn: [],
  source: null,
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  modelsAsked: [],
  defaults: { model: null, effort: null, permissions: null, trustTools: false },
  agents: ["claude"],
  problemDetail: null,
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

const MY_SHIP_ID = "personal::ship";
const MY_SHIP_SUMMARY: FlowSummary = {
  ...SHIP_SUMMARY,
  id: MY_SHIP_ID,
  level: "personal",
  repoPath: null,
};
const MY_SHIP: FlowDetail = {
  ...SHIP,
  deletable: false,
  notReadyIn: [],
  ...MY_SHIP_SUMMARY,
  source: null,
  label: "Personal",
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const call of Object.values(host)) call.mockReset();
  host.pending.mockReturnValue(new Promise(() => undefined));
  host.create.mockReturnValue(new Promise(() => undefined));
  host.prepare.mockResolvedValue({
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [],
  });
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function openNewTask({
  listed = SHIP,
  flows = [
    {
      ...SHIP_SUMMARY,
      launchAsk: listed.launchAsk,
      inputs: listed.inputs,
    },
  ],
  lastRepo = null,
  repos = [PLATFORM, WIDGET],
  at = "/new-task",
  detail = SHIP,
  localDetail = detail,
  loading = false,
  skills = [],
  codexSkills = [],
  startRef = null,
  before = () => undefined,
}: {
  startRef?: string | null;
  before?: () => void;
  skills?: Skill[];
  codexSkills?: Skill[];
  loading?: boolean;
  flows?: FlowSummary[];
  lastRepo?: string | null;
  repos?: Repo[];
  at?: string;
  detail?: FlowDetail | null;
  localDetail?: FlowDetail | null;
  listed?: Pick<FlowSummary, "launchAsk" | "inputs">;
} = {}) {
  const { clear } = renderHook(useFlowFillActions).result.current;
  act(() => {
    clear(SHIP_ID);
    clear(MY_SHIP_ID);
    before();
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(repoListQuery().queryKey, { repos });
  queryClient.setQueryData(preferencesQuery().queryKey, {
    ...PREFERENCES,
    lastRepo,
  });
  queryClient.setQueryData(skillListQuery(PLATFORM.id).queryKey, {
    skills,
    outranked: [],
    folders: { project: [], personal: [] },
  });
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  queryClient.setQueryData(
    skillListQuery(PLATFORM.id, { ...AT_DEFAULT, agent: "codex" }).queryKey,
    {
      skills: codexSkills,
      outranked: [],
      folders: { project: [], personal: [] },
    },
  );
  queryClient.setQueryData(agentModelsQuery(CLAUDE.id).queryKey, MODELS);
  if (!loading) {
    queryClient.setQueryData(flowListQuery(PLATFORM.id).queryKey, { flows });
  }
  queryClient.setQueryData(flowGroupsQuery().queryKey, {
    groups: [
      {
        kind: "personal",
        repoPath: null,
        label: "Personal",
        path: "~/.verdikt/flows",
        baseRefMissing: false,
        flows: [
          {
            ...MY_SHIP_SUMMARY,
            inputCount: 1,
            chain: [
              { label: "plan", path: null },
              { label: "build", path: null },
            ],
            extension: ".yaml",
            notReadyIn: [],
          },
        ],
      },
    ],
  });
  queryClient.setQueryData(flowListQuery(WIDGET.id).queryKey, { flows: [] });
  if (detail !== null) {
    queryClient.setQueryData(flowQuery(SHIP_ID).queryKey, detail);
  }
  if (localDetail !== null) {
    queryClient.setQueryData(
      flowQuery(SHIP_ID, { from: "local" }).queryKey,
      localDetail,
    );
  }
  if (startRef !== null) {
    const start = startAskAt(startRef);
    queryClient.setQueryData(flowQuery(SHIP_ID, { start }).queryKey, detail);
    queryClient.setQueryData(flowListQuery(PLATFORM.id, start).queryKey, {
      flows,
    });
  }
  queryClient.setQueryData(flowQuery(MY_SHIP_ID).queryKey, MY_SHIP);
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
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
        path: "/tasks/$taskId/sessions/$sessionId",
        component: () => <p>Session</p>,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/flows/$flowId",
        component: () => <p>Flow</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    leave: unmount,
    readFlows: (read: FlowSummary[]) => {
      act(() => {
        queryClient.setQueryData(flowListQuery(PLATFORM.id).queryKey, {
          flows: read,
        });
      });
    },
    readShip: (read: FlowDetail | null) => {
      act(() => {
        queryClient.setQueryData(flowQuery(SHIP_ID).queryKey, read);
      });
    },
    search: () => router.state.location.search,
    path: () => router.state.location.pathname,
  };
}

it("opens on the flows of the repository, No flow first, the first flow picked and nothing continued", async () => {
  const view = openNewTask();

  const list = await screen.findByRole("listbox", { name: "Flows" });
  expect(
    within(list)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual([
    "No flowA plain session with your agent.",
    "/ship2 stepsPlan, build, then open the PR.",
  ]);
  expect(
    within(list).getByRole("option", { name: /^\/ship/u }),
  ).toHaveAttribute("aria-selected", "true");
  expect(list).toHaveTextContent("platform");
  expect(screen.getByRole("combobox", { name: "Filter flows" })).toHaveFocus();
  expect(view.search()).toMatchObject({ flow: "" });
});

it("shows only No flow when the source has no flow, and stays on the list", async () => {
  openNewTask({ flows: [] });

  const list = await screen.findByRole("listbox", { name: "Flows" });
  expect(within(list).getAllByRole("option")).toHaveLength(1);
  expect(
    await screen.findByRole("link", { name: /^Continue without a flow/u }),
  ).toBeVisible();
});

it("leaves a flow that cannot start out of the list", async () => {
  openNewTask({
    flows: [
      SHIP_SUMMARY,
      {
        ...SHIP_SUMMARY,
        id: "project:/code/platform:broken",
        token: "/broken",
        name: "broken",
        launchable: false,
        problem: "Step 1 is broken.",
      },
    ],
  });

  await screen.findByRole("option", { name: /^\/ship/u });
  expect(
    screen.queryByRole("option", { name: /^\/broken/u }),
  ).not.toBeInTheDocument();
});

it("changes the flow with a click or an arrow, never with the pointer over it", async () => {
  openNewTask();
  const noFlow = await screen.findByRole("option", { name: /^No flow/u });
  const ship = await screen.findByRole("option", { name: /^\/ship/u });

  fireEvent.mouseEnter(noFlow);
  fireEvent.mouseMove(noFlow);
  expect(ship).toHaveAttribute("aria-selected", "true");

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowUp" });
  expect(noFlow).toHaveAttribute("aria-selected", "true");

  fireEvent.click(ship);
  expect(ship).toHaveAttribute("aria-selected", "true");
});

it("does nothing on Esc at the first level", async () => {
  const view = openNewTask();
  await screen.findByRole("option", { name: /^\/ship/u });

  fireEvent.keyDown(screen.getByRole("combobox"), {
    key: "Escape",
    code: "Escape",
  });

  expect(view.path()).toBe("/new-task");
});

it("comes back from No flow to the list on Esc, No flow picked and the prompt kept", async () => {
  const view = openNewTask();
  fireEvent.click(await screen.findByRole("option", { name: /^No flow/u }));
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const prompt = await screen.findByRole("textbox", { name: "Prompt" });
  expect(prompt).toHaveFocus();
  expect(view.search()).toMatchObject({ flow: "none" });
  fireEvent.change(prompt, { target: { value: "Dark mode" } });

  fireEvent.keyDown(prompt, { key: "Escape", code: "Escape" });

  expect(
    await screen.findByRole("option", { name: /^No flow/u }),
  ).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const again = await screen.findByRole("textbox", { name: "Prompt" });
  expect(again).toHaveValue("Dark mode");
  fireEvent.change(again, { target: { value: "" } });
});

it("comes back from a flow to the list on Esc while typing, the flow picked and its values kept", async () => {
  openNewTask();
  await screen.findByRole("link", { name: /^Continue with \/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const goal = await screen.findByLabelText(/^Goal/u);
  expect(goal).toHaveFocus();
  fireEvent.change(goal, { target: { value: "Fix the login" } });

  fireEvent.keyDown(goal, { key: "Escape", code: "Escape" });

  expect(
    await screen.findByRole("option", { name: /^\/ship/u }),
  ).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const again = await screen.findByLabelText(/^Goal/u);
  expect(again).toHaveValue("Fix the login");
  fireEvent.change(again, { target: { value: "" } });
});

const [PLAN, BUILD] = SHIP.steps;
if (PLAN === undefined || BUILD === undefined) throw new Error("no steps");
const TEXT_SHIP: FlowDetail = {
  ...SHIP,
  deletable: false,
  notReadyIn: [],
  launchAsk: "text",
  inputs: [],
  steps: [{ ...PLAN, takesLaunchText: true }, BUILD],
};
const READY_SHIP: FlowDetail = { ...SHIP, launchAsk: "nothing", inputs: [] };

it("asks what to work on when a step takes the launch text, and never starts without it", async () => {
  const form = await openShip(TEXT_SHIP);
  const text = screen.getByRole("textbox", { name: /What should it work on/u });
  expect(text).toHaveFocus();
  expect(text).toHaveAccessibleDescription(
    "A ticket, a link or a few words. Given to step 1.",
  );

  fireEvent.click(within(form).getByRole("button", { name: /^Launch/u }));

  expect(host.prepare).not.toHaveBeenCalled();
  expect(text).toHaveAccessibleDescription(/Say what \/ship should work on\./u);

  fireEvent.change(text, { target: { value: "ACME-12" } });
  pressConfirm();

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "/ship ACME-12", inputs: null }),
    );
  });
});

it("launches a project flow that asks for nothing straight from the list with ⌘↵", async () => {
  openNewTask({ detail: READY_SHIP, listed: READY_SHIP });
  await screen.findByRole("button", { name: /^Launch/u });

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "/ship", repoId: PLATFORM.id }),
    );
  });
});

it("launches once, as soon as the flow is read, when ⌘↵ came first", async () => {
  const view = openNewTask({ detail: null, listed: READY_SHIP });
  await screen.findByRole("option", { name: /^\/ship/u });

  pressConfirm();
  pressConfirm();
  expect(view.search()).toMatchObject({ flow: "" });
  view.readShip(READY_SHIP);

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
});

it("forgets a ⌘↵ that came before the flow was read once another row is picked", async () => {
  const view = openNewTask({ detail: null, listed: READY_SHIP });
  const ship = await screen.findByRole("option", { name: /^\/ship/u });
  pressConfirm();

  fireEvent.click(screen.getByRole("option", { name: /^No flow/u }));
  fireEvent.click(ship);
  view.readShip(READY_SHIP);

  expect(await screen.findByRole("button", { name: /^Launch/u })).toBeVisible();
  expect(host.create).not.toHaveBeenCalled();
  expect(host.prepare).not.toHaveBeenCalled();
});

it("says that a flow launched from the list runs in the checkout", async () => {
  openNewTask({
    detail: { ...READY_SHIP, onCheckout: true },
    listed: READY_SHIP,
  });

  expect(await screen.findByRole("button", { name: /^Launch/u })).toBeVisible();
  expect(
    screen.getByText("Runs in your checkout, with no worktree."),
  ).toBeVisible();
});

it("keeps the action in its place while the flow is read, and opens the form from it", async () => {
  const view = openNewTask({ detail: null });

  fireEvent.click(
    await screen.findByRole("link", { name: /^Continue with \/ship/u }),
  );

  await vi.waitFor(() => {
    expect(view.search()).toMatchObject({ flow: SHIP_ID });
  });
});

it("holds a ⌘↵ of the form until the flows of the repository are read", async () => {
  const view = openNewTask({
    loading: true,
    detail: READY_SHIP,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  await screen.findByText("Ready to launch");

  pressConfirm();
  expect(host.prepare).not.toHaveBeenCalled();
  view.readFlows([SHIP_SUMMARY]);

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
});

it("launches with what the form held at ⌘↵, though a field changed while the flows were read", async () => {
  const view = openNewTask({
    loading: true,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const goal = await screen.findByLabelText(/^Goal/u);
  fireEvent.change(goal, { target: { value: "Fix" } });
  pressConfirm();

  fireEvent.change(goal, { target: { value: "Fix the lo" } });
  view.readFlows([SHIP_SUMMARY]);

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ inputs: { goal: "Fix" } }),
    );
  });
});

it("says on the field that a value the browser cannot read is not finished, and launches nothing", async () => {
  const [goal] = SHIP.inputs;
  if (goal === undefined) {
    throw new Error("SHIP has no input");
  }
  openNewTask({
    detail: {
      ...SHIP,
      inputs: [{ ...goal, types: ["date"], required: false }],
    },
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const field = await screen.findByLabelText(/^Goal/u);
  Object.defineProperty(field, "validity", { value: { badInput: true } });

  pressConfirm();

  expect(
    await screen.findByText("Finish this value, or empty it."),
  ).toBeVisible();
  expect(field).toHaveFocus();
  expect(host.prepare).not.toHaveBeenCalled();
});

it("takes back that a value is not finished once it is emptied, though its text never changed", async () => {
  const [goal] = SHIP.inputs;
  if (goal === undefined) {
    throw new Error("SHIP has no input");
  }
  openNewTask({
    detail: {
      ...SHIP,
      inputs: [{ ...goal, types: ["date"], required: false }],
    },
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const field = await screen.findByLabelText(/^Goal/u);
  const validity = { badInput: true };
  Object.defineProperty(field, "validity", { value: validity });
  pressConfirm();
  await screen.findByText("Finish this value, or empty it.");

  fireEvent.keyUp(field, { key: "Backspace" });
  expect(screen.getByText("Finish this value, or empty it.")).toBeVisible();
  validity.badInput = false;
  fireEvent.keyUp(field, { key: "Backspace" });

  expect(
    screen.queryByText("Finish this value, or empty it."),
  ).not.toBeInTheDocument();
});

it("moves the graph of the form with the up and down keys, no list being there to take them", async () => {
  await openShip();
  const steps = within(
    screen.getByRole("region", { name: "Steps of the flow" }),
  );
  fireEvent.click(steps.getByRole("button", { name: "Graph" }));

  const free = fireEvent.keyDown(
    steps.getByRole("button", { name: /build/u }),
    {
      key: "ArrowDown",
    },
  );

  expect(free).toBe(false);
});

it("puts the cursor on the picked option of a first field that is a choice", async () => {
  const [goal] = SHIP.inputs;
  if (goal === undefined) {
    throw new Error("SHIP has no input");
  }
  openNewTask({
    detail: {
      ...SHIP,
      inputs: [
        {
          ...goal,
          types: ["choice"],
          options: ["low", "high"],
          default: "high",
        },
      ],
    },
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });

  expect(await screen.findByRole("radio", { name: "high" })).toHaveFocus();
});

it("starts nothing once the form was left with Esc while the launch was being checked", async () => {
  const prepared = Promise.withResolvers<unknown>();
  host.prepare.mockReturnValue(prepared.promise);
  await openShip();
  const goal = screen.getByLabelText(/^Goal/u);
  fireEvent.change(goal, { target: { value: "Fix the login" } });
  pressConfirm();
  await vi.waitFor(() => {
    expect(host.prepare).toHaveBeenCalled();
  });

  fireEvent.keyDown(goal, { key: "Escape", code: "Escape" });
  await screen.findByRole("listbox", { name: "Flows" });
  await act(async () => {
    prepared.resolve({
      refused: null,
      missing: [],
      missingAgents: [],
      secrets: [],
      tools: null,
      signIns: [],
      flowTrusts: [],
      questions: [],
    });
    await prepared.promise;
  });

  expect(host.create).not.toHaveBeenCalled();
  expect(screen.getByRole("listbox", { name: "Flows" })).toBeVisible();
});

it("shows what a step does when it is clicked, in the list and in the graph", async () => {
  openNewTask({
    detail: {
      ...READY_SHIP,
      steps: READY_SHIP.steps.map((step) => ({
        ...step,
        args: `Do ${step.id}`,
      })),
    },
  });
  const steps = within(await screen.findByRole("region", { name: "Preview" }));

  fireEvent.click(steps.getByRole("button", { name: /plan/u }));
  expect(steps.getAllByText("Do plan").length).toBeGreaterThan(1);

  fireEvent.click(steps.getByRole("button", { name: "Graph" }));
  expect(steps.queryByText("Do build")).not.toBeInTheDocument();
  const build = steps.getByRole("button", { name: /build/u });
  fireEvent.click(build);
  const detail = within(steps.getByRole("region", { name: "Step /build" }));
  expect(detail.getByText("Do build")).toBeVisible();
  expect(detail.getByText("Session")).toBeVisible();
  fireEvent.click(detail.getByRole("button", { name: "Close the step" }));
  expect(steps.queryByText("Do build")).not.toBeInTheDocument();
  expect(build).toHaveFocus();

  fireEvent.keyDown(build, { key: "ArrowUp" });
  expect(screen.getByRole("combobox")).toHaveFocus();
  expect(screen.getByRole("option", { name: /^No flow/u })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

it("folds a long prompt of a step behind Show more, in the list and in the graph, each step folded on its own", async () => {
  const user = userEvent.setup();
  const height = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get");
  height.mockReturnValue(200);
  onTestFinished(() => {
    height.mockRestore();
  });
  openNewTask({
    detail: {
      ...READY_SHIP,
      steps: READY_SHIP.steps.map((step) => ({
        ...step,
        args: `Do ${step.id}`,
      })),
    },
  });
  const steps = within(await screen.findByRole("region", { name: "Preview" }));
  const promptOf = (id: string): HTMLElement =>
    steps.getByText(`Do ${id}`, { selector: "dd p" });

  await user.click(steps.getByRole("button", { name: /plan/u }));
  expect(promptOf("plan")).toHaveClass("line-clamp-6");
  await user.click(steps.getByRole("button", { name: "Show more" }));
  expect(promptOf("plan")).not.toHaveClass("line-clamp-6");
  await user.click(steps.getByRole("button", { name: "Show less" }));
  expect(promptOf("plan")).toHaveClass("line-clamp-6");

  await user.click(steps.getByRole("button", { name: "Graph" }));
  await user.click(steps.getByRole("button", { name: /plan/u }));
  await user.click(steps.getByRole("button", { name: "Show more" }));
  await user.click(steps.getByRole("button", { name: /build/u }));
  expect(promptOf("build")).toHaveClass("line-clamp-6");
  expect(steps.getByRole("button", { name: "Show more" })).toBeVisible();
});

it("offers no Show more on a prompt that fits", async () => {
  const user = userEvent.setup();
  openNewTask({ detail: READY_SHIP });
  const steps = within(await screen.findByRole("region", { name: "Preview" }));

  await user.click(steps.getByRole("button", { name: /plan/u }));

  expect(steps.getByText("Then")).toBeVisible();
  expect(
    steps.queryByRole("button", { name: "Show more" }),
  ).not.toBeInTheDocument();
});

it("stays on the list on ↵ over a flow that asks for nothing, with the focus on Launch", async () => {
  const view = openNewTask({ detail: null, listed: READY_SHIP });
  const launch = await screen.findByRole("button", { name: /^Launch/u });

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  expect(launch).toHaveFocus();
  view.readShip(READY_SHIP);
  await screen.findByRole("list", { name: "Steps" });

  expect(launch).toHaveFocus();
  expect(screen.getByRole("button", { name: "Add a label" })).toBeVisible();
  expect(view.search()).toMatchObject({ flow: "" });
  expect(host.create).not.toHaveBeenCalled();
});

it("launches nothing when ↵ is held down over a flow that asks for nothing", async () => {
  openNewTask({ detail: READY_SHIP, listed: READY_SHIP });
  const launch = await screen.findByRole("button", { name: /^Launch/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

  const free = fireEvent.keyDown(launch, { key: "Enter", repeat: true });

  expect(free).toBe(false);
});

it("opens the form of a flow not read yet at once, with its name, its fields and Launch, and keeps what is typed meanwhile", async () => {
  const view = openNewTask({ detail: null });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

  const form = await screen.findByRole("form", { name: "Inputs of /ship" });
  expect(within(form).getByRole("button", { name: /^Launch/u })).toBeEnabled();
  const goal = within(form).getByLabelText(/^Goal/u);
  expect(goal).toHaveFocus();
  fireEvent.change(goal, { target: { value: "Fix the login" } });
  view.readShip(SHIP);
  await screen.findByRole("list", { name: "Steps" });

  expect(goal).toBeInTheDocument();
  expect(goal).toHaveValue("Fix the login");
  expect(goal).toHaveFocus();
  expect(host.prepare).not.toHaveBeenCalled();
});

it("launches with what was typed before ⌘↵ once the flow is read, and nothing typed after", async () => {
  const view = openNewTask({ detail: null });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const goal = await screen.findByLabelText(/^Goal/u);
  fireEvent.change(goal, { target: { value: "Fix" } });
  pressConfirm();
  fireEvent.change(goal, { target: { value: "Fix it" } });
  expect(host.prepare).not.toHaveBeenCalled();
  view.readShip(SHIP);

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ inputs: { goal: "Fix" } }),
    );
  });
  expect(host.create).toHaveBeenCalledOnce();
});

it("says which field is missing at once on ⌘↵, before the flow is read, and never launches by itself after", async () => {
  const view = openNewTask({ detail: null });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  await screen.findByRole("form", { name: "Inputs of /ship" });
  pressConfirm();
  expect(await screen.findByText("/ship needs its Goal.")).toBeVisible();
  const goal = screen.getByLabelText(/^Goal/u);
  expect(goal).toHaveFocus();
  fireEvent.change(goal, { target: { value: "Fix the login" } });
  view.readShip(SHIP);
  await screen.findByRole("list", { name: "Steps" });

  expect(goal).toHaveValue("Fix the login");
  expect(host.prepare).not.toHaveBeenCalled();
});

it("waits for the flow before it says a branch is missing, whose default is the base ref", async () => {
  const branch = withInput({ types: ["branch"] });
  const view = openNewTask({ detail: null, listed: branch });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  await screen.findByRole("form", { name: "Inputs of /ship" });

  pressConfirm();
  expect(screen.queryByText("/ship needs its Goal.")).not.toBeInTheDocument();
  view.readShip({
    ...branch,
    source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5" },
  });

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ inputs: { goal: "origin/main" } }),
    );
  });
});

it("forgets a held ⌘↵ when the flow could not be read, and says so", async () => {
  const view = openNewTask({ detail: null });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  fireEvent.change(await screen.findByLabelText(/^Goal/u), {
    target: { value: "Fix" },
  });
  pressConfirm();
  view.readShip(null);

  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("button", { name: /^Launch/u })).toBeDisabled();
  expect(host.prepare).not.toHaveBeenCalled();
});

it("forgets a held ⌘↵ once a second one is refused", async () => {
  const view = openNewTask({ detail: null });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const goal = await screen.findByLabelText(/^Goal/u);
  fireEvent.change(goal, { target: { value: "Fix" } });
  pressConfirm();
  fireEvent.change(goal, { target: { value: "" } });
  pressConfirm();
  expect(await screen.findByText("/ship needs its Goal.")).toBeVisible();
  view.readShip(SHIP);
  await screen.findByRole("list", { name: "Steps" });

  expect(host.prepare).not.toHaveBeenCalled();
  expect(host.create).not.toHaveBeenCalled();
});

it("launches nothing from the form when ↵ is held down, in a one-line field or on Launch", async () => {
  await openShip(withInput({ types: ["number"], default: "2" }));
  const goal = await screen.findByLabelText(/^Goal/u);
  const launch = screen.getByRole("button", { name: /^Launch/u });

  expect(fireEvent.keyDown(goal, { key: "Enter", repeat: true })).toBe(false);
  expect(fireEvent.keyDown(launch, { key: "Enter", repeat: true })).toBe(false);
  expect(fireEvent.keyDown(goal, { key: "Enter" })).toBe(true);
});

it("puts the cursor back in the form when the flow read no longer has the field that held it", async () => {
  const view = openNewTask({ detail: null });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  expect(await screen.findByLabelText(/^Goal/u)).toHaveFocus();
  view.readShip(withInput({ name: "issue", label: "Issue" }));

  expect(await screen.findByLabelText(/^Issue/u)).toHaveFocus();
});

it("shows the launch text field at once while its flow is read, and keeps the cursor in it", async () => {
  const view = openNewTask({ detail: null, listed: TEXT_SHIP });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const text = await screen.findByRole("textbox", {
    name: /What should it work on/u,
  });
  expect(text).toHaveFocus();
  fireEvent.change(text, { target: { value: "ACME-12" } });
  view.readShip(TEXT_SHIP);
  await screen.findByRole("list", { name: "Steps" });

  expect(text).toBeInTheDocument();
  expect(text).toHaveFocus();
  expect(text).toHaveValue("ACME-12");
  expect(text).toHaveAccessibleDescription(
    "A ticket, a link or a few words. Given to step 1.",
  );
});

it("keeps what was typed before the flow was read when Esc goes back to the list", async () => {
  const view = openNewTask({ detail: null });
  await screen.findByRole("option", { name: /^\/ship/u });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  const goal = await screen.findByLabelText(/^Goal/u);
  fireEvent.change(goal, { target: { value: "Fix the login" } });

  fireEvent.keyDown(goal, { key: "Escape", code: "Escape" });
  await screen.findByRole("listbox", { name: "Flows" });
  view.readShip(SHIP);
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

  expect(await screen.findByLabelText(/^Goal/u)).toHaveValue("Fix the login");
});

it("is ready to launch when the form of a flow that asks for nothing is opened by its address", async () => {
  await openShip(READY_SHIP);

  expect(await screen.findByText("Ready to launch")).toBeVisible();
  expect(screen.getByRole("button", { name: /^Launch/u })).toHaveFocus();
});

it("says what No flow is once picked", async () => {
  openNewTask();
  fireEvent.click(await screen.findByRole("option", { name: /^No flow/u }));

  const preview = within(screen.getByRole("region", { name: "Preview" }));
  expect(
    preview.getByText("A plain session: you talk to your agent."),
  ).toBeVisible();
  expect(preview.getByText("Just you and your agent")).toBeVisible();
  expect(
    preview.getByText("One session in its own worktree, no steps."),
  ).toBeVisible();
  expect(preview.getByText("You write the prompt next.")).toBeVisible();
});

it("says to pick a flow when the filter matches none", async () => {
  openNewTask();
  await screen.findByRole("option", { name: /^\/ship/u });

  fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzzz" } });

  expect(screen.getByText("No flow matches.")).toBeVisible();
  expect(screen.getByText("Pick a flow to see its steps.")).toBeVisible();
});

it("says the arguments of a skill in the list of the steps, and nothing of what the skill is for", async () => {
  openNewTask({
    detail: {
      ...TEXT_SHIP,
      steps: [
        { ...PLAN, args: "Plan $ARGUMENTS", description: "Plans anything." },
        { ...BUILD, description: "Builds anything." },
      ],
    },
  });
  const steps = await screen.findByRole("list", { name: "Steps" });

  expect(steps).toHaveTextContent("Plan ‹what you type›");
  expect(steps).not.toHaveTextContent("anything.");
});

it("says which tool a step runs, what it is given, that it asks first, and which tools an agent can use", async () => {
  openNewTask({
    detail: {
      ...TEXT_SHIP,
      steps: [
        {
          ...PLAN,
          kind: "tool",
          id: "publish",
          skill: "reports/publish",
          with: { client: "nova" },
          confirm: true,
        },
        { ...BUILD, tools: ["stats/*", "videos/details"] },
      ],
    },
  });
  const publish = await screen.findByRole("button", { name: /publish/u });
  expect(publish).toHaveTextContent(/Asks first\s*Tool/u);

  fireEvent.click(publish);
  const steps = screen.getByRole("list", { name: "Steps" });
  expect(steps).toHaveTextContent("Runsreports/publish");
  expect(steps).toHaveTextContent("Withclient: nova");

  const build = within(steps).getAllByRole("button").at(-1);
  expect(build).toBeDefined();
  if (build !== undefined) fireEvent.click(build);
  expect(steps).toHaveTextContent("Toolsstats/*, videos/details");
});

it("sends a flow that asks for text to its form on ⌘↵ in the list", async () => {
  openNewTask({ detail: TEXT_SHIP, listed: TEXT_SHIP });
  await screen.findByRole("link", { name: /^Continue with \/ship/u });

  pressConfirm();

  expect(
    await screen.findByRole("textbox", { name: /What should it work on/u }),
  ).toBeVisible();
  expect(host.prepare).not.toHaveBeenCalled();
});

it("says where the flow runs", async () => {
  await openShip();
  expect(screen.getByText("Runs in its own worktree.")).toBeVisible();
});

it("says that a flow with no worktree runs in the checkout", async () => {
  await openShip({ ...SHIP, onCheckout: true });
  expect(
    screen.getByText("Runs in your checkout, with no worktree."),
  ).toBeVisible();
});

it("hides what is typed in a secret input", async () => {
  await openShip(withInput({ label: "Code", types: ["text"], secret: true }));
  expect(screen.getByLabelText(/^Code/u)).toHaveAttribute("type", "password");
});

it("previews the flow picked and continues to its form", async () => {
  const view = openNewTask({
    at: `/new-task?pick=${encodeURIComponent(SHIP_ID)}`,
  });

  fireEvent.click(
    await screen.findByRole("link", { name: /^Continue with \/ship/u }),
  );

  expect(
    await screen.findByRole("form", { name: "Inputs of /ship" }),
  ).toBeInTheDocument();
  expect(view.search()).toMatchObject({ flow: SHIP_ID });
});

it("previews a flow card on a click, and continues to its form only on ↵", async () => {
  const view = openNewTask();

  fireEvent.click(await screen.findByRole("option", { name: /^\/ship/u }));

  expect(
    await screen.findByRole("link", { name: /^Continue with \/ship/u }),
  ).toBeVisible();
  expect(view.search()).toMatchObject({ flow: "" });

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

  expect(
    await screen.findByRole("form", { name: "Inputs of /ship" }),
  ).toBeInTheDocument();
  expect(view.search()).toMatchObject({ flow: SHIP_ID });
});

const LOCAL = { files: 2, only: false, outdated: false, branch: "feat/ship" };
const LOCAL_SHIP: FlowDetail = {
  ...SHIP,
  deletable: false,
  notReadyIn: [],
  local: LOCAL,
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5" },
  localChanges: {
    files: [
      {
        path: ".verdikt/flows/ship.yaml",
        change: "changed",
        discarded: true,
        digest: "d1",
        diff: null,
      },
      {
        path: "scripts/judge.sh",
        change: "new",
        discarded: true,
        digest: "d1",
        diff: null,
      },
    ],
    stepCount: 2,
    problem: null,
    problemDetail: null,
  },
};

it("runs a flow from its base ref unless the checkout's branch is picked, then continues to launch its working-tree copy", async () => {
  const view = openNewTask({
    flows: [{ ...SHIP_SUMMARY, local: LOCAL }],
    detail: LOCAL_SHIP,
    at: `/new-task?pick=${encodeURIComponent(SHIP_ID)}`,
  });

  const runFrom = await screen.findByRole("group", { name: "Run from" });
  const base = within(runFrom).getByRole("button", {
    name: "origin/main · a1b2c3d",
  });
  expect(base).toHaveAttribute("aria-current", "page");
  expect(
    screen.getByRole("link", { name: /^Continue with \/ship/u }),
  ).toBeVisible();

  fireEvent.click(
    within(runFrom).getByRole("button", { name: "feat/ship · 2 files differ" }),
  );
  expect(
    screen.getByText(
      "/ship runs from your working tree, not pushed yet: .verdikt/flows/ship.yaml, scripts/judge.sh.",
    ),
  ).toBeVisible();
  fireEvent.click(
    screen.getByRole("link", {
      name: /^Continue with \/ship from your local copy/u,
    }),
  );

  const form = await screen.findByRole("form", { name: "Inputs of /ship" });
  expect(view.search()).toMatchObject({ flow: SHIP_ID, from: "local" });
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  fireEvent.click(
    within(form).getByRole("button", { name: /^Launch from your local copy/u }),
  );

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({ prompt: "/ship", from: "local" }),
  );
  expect(host.create).toHaveBeenCalledWith(
    expect.objectContaining({ prompt: "/ship", from: "local" }),
  );
});

it("offers the version to run on the form of a flow opened from elsewhere, and keeps what was typed when it changes", async () => {
  const view = openNewTask({
    flows: [{ ...SHIP_SUMMARY, local: LOCAL }],
    detail: LOCAL_SHIP,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });
  const runFrom = screen.getByRole("group", { name: "Run from" });
  expect(
    within(runFrom).getByRole("button", { name: "origin/main · a1b2c3d" }),
  ).toHaveAttribute("aria-current", "page");
  expect(
    within(form).getByRole("button", { name: /^Launch/u }),
  ).not.toHaveTextContent("local copy");
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });

  fireEvent.click(
    within(runFrom).getByRole("button", { name: "feat/ship · 2 files differ" }),
  );

  expect(
    await within(form).findByRole("button", {
      name: /^Launch from your local copy/u,
    }),
  ).toBeEnabled();
  expect(view.search()).toMatchObject({ flow: SHIP_ID, from: "local" });
  expect(screen.getByLabelText(/^Goal/u)).toHaveValue("Fix the login");
});

it("shows the steps and asks for the inputs of the version it launches", async () => {
  const [goal] = SHIP.inputs;
  if (goal === undefined) throw new Error("the flow asks for nothing");
  openNewTask({
    flows: [{ ...SHIP_SUMMARY, local: LOCAL }],
    detail: LOCAL_SHIP,
    localDetail: {
      ...LOCAL_SHIP,
      stepCount: 0,
      steps: [],
      inputs: [{ ...goal, name: "who", label: "Who" }],
    },
    at: `/new-task?pick=${encodeURIComponent(SHIP_ID)}`,
  });
  const runFrom = await screen.findByRole("group", { name: "Run from" });
  const asks = screen.getByRole("list", { name: "Asks for" });
  expect(asks).toHaveTextContent("Goal");

  fireEvent.click(
    within(runFrom).getByRole("button", { name: "feat/ship · 2 files differ" }),
  );

  await vi.waitFor(() => {
    expect(screen.getByRole("list", { name: "Asks for" })).toHaveTextContent(
      "Who",
    );
  });
  fireEvent.click(screen.getByRole("link", { name: /from your local copy/u }));
  await screen.findByRole("form", { name: "Inputs of /ship" });
  expect(screen.getByLabelText(/^Who/u)).toBeInTheDocument();
  expect(screen.queryByLabelText(/^Goal/u)).not.toBeInTheDocument();
});

it("launches a flow from its base ref by default", async () => {
  openNewTask({
    flows: [{ ...SHIP_SUMMARY, local: LOCAL }],
    detail: LOCAL_SHIP,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  fireEvent.click(
    within(form).getByRole("button", { name: /^Launch(?! local)/u }),
  );

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(host.create).toHaveBeenCalledWith(
    expect.objectContaining({ from: "base" }),
  );
});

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

it("says on the field that a required input is empty once launched, then launches the flow with its inputs by name", async () => {
  openNewTask({ at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}` });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });
  expect(form).toHaveTextContent("platform");
  expect(screen.queryByText("/ship needs its Goal.")).not.toBeInTheDocument();

  pressConfirm();

  expect(await screen.findByText("/ship needs its Goal.")).toBeVisible();
  expect(host.prepare).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  fireEvent.click(within(form).getByRole("button", { name: /^Launch/u }));

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({
      repoId: PLATFORM.id,
      prompt: "/ship",
      inputs: { goal: "Fix the login" },
    }),
  );
  expect(host.create).toHaveBeenCalledWith(
    expect.objectContaining({
      repoId: PLATFORM.id,
      prompt: "/ship",
      inputs: { goal: "Fix the login" },
    }),
  );
});

const [GOAL] = SHIP.inputs;

function withInput(
  overrides: Partial<FlowDetail["inputs"][number]>,
): FlowDetail {
  if (GOAL === undefined) throw new Error("no goal");
  return { ...SHIP, inputs: [{ ...GOAL, ...overrides }] };
}

async function openShip(detail: FlowDetail = SHIP): Promise<HTMLElement> {
  openNewTask({ at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`, detail });
  return screen.findByRole("form", { name: "Inputs of /ship" });
}

it("launches a flow with the skill picked in its field, and refuses to without one", async () => {
  const detail = withInput({ types: ["skill"] });
  openNewTask({
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
    detail,
    skills: [RETITLE],
  });
  const field = await screen.findByRole("button", {
    name: "Goal: Choose a skill",
  });
  expect(field).toHaveFocus();
  pressConfirm();
  expect(await screen.findByText("/ship needs its Goal.")).toBeVisible();

  fireEvent.click(field);
  fireEvent.click(await screen.findByRole("option", { name: /^\/retitle/u }));
  expect(screen.getByRole("button", { name: "Goal: /retitle" })).toBeVisible();
  pressConfirm();

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ inputs: { goal: "project/retitle" } }),
    );
  });
});

it("keeps the prompt of a second flow sent while the first one still starts", async () => {
  host.prepare.mockReturnValue(new Promise(() => undefined));
  openNewTask({ at: `/new-task?flow=${NO_FLOW}` });
  const prompt = await screen.findByRole("textbox");
  fireEvent.change(prompt, { target: { value: "/ship the login" } });
  pressConfirm();
  expect(prompt).toHaveValue("");
  await vi.waitFor(() => {
    expect(host.prepare).toHaveBeenCalledOnce();
  });

  fireEvent.change(prompt, { target: { value: "/ship the footer" } });
  pressConfirm();

  expect(host.prepare).toHaveBeenCalledOnce();
  expect(prompt).toHaveValue("/ship the footer");
});

it("does not continue on ↵ with a local copy that cannot start", async () => {
  const { localChanges } = LOCAL_SHIP;
  if (localChanges === null) throw new Error("no local copy");
  const view = openNewTask({
    flows: [{ ...SHIP_SUMMARY, local: LOCAL }],
    detail: {
      ...LOCAL_SHIP,
      deletable: false,
      notReadyIn: [],
      localChanges: { ...localChanges, problem: "Step 2 is broken." },
    },
    at: `/new-task?pick=${encodeURIComponent(SHIP_ID)}`,
  });
  const runFrom = await screen.findByRole("group", { name: "Run from" });
  const [, local] = within(runFrom).getAllByRole("button");
  if (local === undefined) throw new Error("no local copy to pick");
  fireEvent.click(local);
  expect(await screen.findByText("Step 2 is broken.")).toBeVisible();

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(view.search()).toMatchObject({ flow: "" });
});

it("starts one task when Launch is clicked twice", async () => {
  const prepared = Promise.withResolvers<unknown>();
  host.prepare.mockReturnValue(prepared.promise);
  const form = await openShip();
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  const launch = within(form).getByRole("button", { name: /^Launch/u });

  fireEvent.click(launch);
  fireEvent.click(launch);
  prepared.resolve({
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [],
  });

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalled();
  });
  expect(host.prepare).toHaveBeenCalledOnce();
  expect(host.create).toHaveBeenCalledOnce();
});

it("launches again after a launch that was refused", async () => {
  host.prepare.mockRejectedValueOnce(new Error("offline"));
  const form = await openShip();
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  const launch = within(form).getByRole("button", { name: /^Launch/u });

  fireEvent.click(launch);
  await vi.waitFor(() => {
    expect(launch).not.toHaveAttribute("aria-disabled");
  });
  fireEvent.click(launch);

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
});

it("gives the focus back to the field once the start question is closed", async () => {
  host.prepare.mockResolvedValue({
    flow: "ship",
    refused: null,
    missing: ["jq"],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [],
  });
  await openShip();
  const goal = screen.getByLabelText(/^Goal/u);
  fireEvent.change(goal, { target: { value: "Fix the login" } });
  pressConfirm();

  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

  await vi.waitFor(() => {
    expect(goal).toHaveFocus();
  });
});

it("says on the prompt of No flow that it is empty once launched, until something is typed", async () => {
  openNewTask({ at: "/new-task?flow=none" });
  const field = await screen.findByRole("textbox", { name: "Prompt" });
  fireEvent.change(field, { target: { value: " " } });

  pressConfirm();

  expect(await screen.findByText("Say what you want first.")).toBeVisible();
  expect(field).toHaveAccessibleDescription("Say what you want first.");
  expect(field).toBeInvalid();
  fireEvent.change(field, { target: { value: "Dark mode" } });
  expect(field).toBeValid();
  fireEvent.change(field, { target: { value: "" } });
});

it("launches again once the start question was canceled, and never behind it", async () => {
  host.prepare.mockResolvedValue({
    flow: "ship",
    refused: null,
    missing: ["jq"],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [],
  });
  await openShip();
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });

  pressConfirm();
  const cancel = await screen.findByRole("button", { name: "Cancel" });
  pressConfirm();
  expect(host.prepare).toHaveBeenCalledOnce();

  fireEvent.click(cancel);
  pressConfirm();

  expect(
    await screen.findByRole("button", { name: "Cancel" }),
  ).toBeInTheDocument();
  expect(host.prepare).toHaveBeenCalledTimes(2);
});

it("puts the cursor in the input ⌘↵ found empty", async () => {
  await openShip();

  pressConfirm();

  expect(await screen.findByText("/ship needs its Goal.")).toBeVisible();
  expect(screen.getByLabelText(/^Goal/u)).toHaveFocus();
});

it("says the bounds of a number under its field while it is typed, and launches nothing", async () => {
  const form = await openShip(
    withInput({ label: "Rounds", types: ["number"], max: 5 }),
  );

  fireEvent.change(screen.getByLabelText(/^Rounds/u), {
    target: { value: "6" },
  });

  expect(screen.getByLabelText(/^Rounds/u)).toHaveAccessibleDescription(
    "5 at most.",
  );
  fireEvent.click(within(form).getByRole("button", { name: /^Launch/u }));
  expect(host.prepare).not.toHaveBeenCalled();
});

it("launches with the variant typed in the new row and not added yet", async () => {
  const form = await openShip(
    withInput({
      name: "variants",
      types: ["list"],
      required: false,
      items: [{ value: "careful", label: "careful", budget: null }],
    }),
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Run careful" }));
  expect(screen.getByText("Check at least one variant.")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Add a variant" }));
  const typed = screen.getByRole("textbox", { name: "New variant value" });
  expect(typed).toHaveFocus();
  fireEvent.change(typed, { target: { value: "deep" } });
  fireEvent.click(within(form).getByRole("button", { name: /^Launch/u }));

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ inputs: { variants: '["deep"]' } }),
    );
  });
});

it("goes back to Add a variant once a variant is added", async () => {
  await openShip(
    withInput({
      name: "variants",
      types: ["list"],
      required: false,
      items: [{ value: "careful", label: "careful", budget: null }],
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add a variant" }));
  const typed = screen.getByRole("textbox", { name: "New variant value" });
  fireEvent.change(typed, { target: { value: "deep" } });

  fireEvent.keyDown(typed, { key: "Enter" });

  expect(screen.getByRole("button", { name: "Add a variant" })).toHaveFocus();
});

it("says why a flow cannot start", async () => {
  const problem =
    "Step 2 has workspace: own, but no later step joins its lanes.";
  const form = await openShip({ ...SHIP, launchable: false, problem });

  expect(within(form).getByRole("alert")).toHaveTextContent(problem);
  expect(within(form).getByRole("button", { name: /^Launch/u })).toBeDisabled();
});

it("runs a project flow in the repository it lives in, whichever repository was used last", async () => {
  openNewTask({
    lastRepo: WIDGET.id,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });
  expect(form).toHaveTextContent("platform");

  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  fireEvent.click(within(form).getByRole("button", { name: /^Launch/u }));

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: PLATFORM.id }),
    );
  });
});

it("says a personal flow of the same name replaces a project flow, and launches nothing", async () => {
  openNewTask({
    flows: [MY_SHIP_SUMMARY],
    lastRepo: WIDGET.id,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });

  expect(form).toHaveTextContent("platform");
  expect(screen.getByText("Your personal /ship replaces it.")).toBeVisible();
  expect(form).not.toHaveTextContent("is not in platform");
  expect(
    screen.queryByRole("button", { name: /^Repository/u }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  expect(within(form).getByRole("button", { name: /^Launch/u })).toBeDisabled();
});

it("says why a personal flow is not ready in the repository chosen, and launches nothing there", async () => {
  const problem =
    "Step 1 gives the agent the MCP server notes, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares.";
  openNewTask({
    flows: [{ ...MY_SHIP_SUMMARY, launchable: false, problem }],
    at: `/new-task?flow=${encodeURIComponent(MY_SHIP_ID)}`,
  });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });

  expect(await within(form).findByRole("alert")).toHaveTextContent(problem);
  expect(within(form).getByRole("button", { name: /^Launch/u })).toBeDisabled();
});

it("names the repository of a project flow while its flows load, without a menu", async () => {
  openNewTask({
    loading: true,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });

  expect(form).toHaveTextContent("platform");
  expect(
    screen.queryByRole("button", { name: /^Repository/u }),
  ).not.toBeInTheDocument();
});

async function backToAllFlows(): Promise<void> {
  fireEvent.click(await screen.findByRole("link", { name: /^All flows/u }));
  await screen.findByRole("listbox");
}

it("keeps the repository of a flow in the prompt, from All flows to No flow and back", async () => {
  openNewTask({
    lastRepo: WIDGET.id,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  await backToAllFlows();
  fireEvent.click(screen.getByRole("option", { name: /^No flow/u }));
  fireEvent.click(
    await screen.findByRole("link", { name: /^Continue without a flow/u }),
  );

  expect(
    await screen.findByRole("button", { name: "Repository: platform" }),
  ).toBeVisible();

  await backToAllFlows();

  expect(
    await screen.findByRole("button", { name: "Flows from: platform" }),
  ).toBeVisible();
});

async function openSources(): Promise<void> {
  fireEvent.pointerDown(
    await screen.findByRole("button", { name: /^Flows from/u }),
    { button: 0, ctrlKey: false },
  );
}

async function chooseFrom(name: RegExp): Promise<void> {
  await openSources();
  fireEvent.click(await screen.findByRole("menuitemradio", { name }));
}

it("lists the flows of Personal once chosen, with the filter ready for the keys, and remembers it", async () => {
  const view = openNewTask();
  await screen.findByRole("option", { name: /^\/ship/u });

  await chooseFrom(/^Personal/u);

  expect(
    await screen.findByRole("button", { name: "Flows from: Personal" }),
  ).toBeVisible();
  await vi.waitFor(() => {
    expect(screen.getByRole("combobox")).toHaveFocus();
  });
  view.leave();

  openNewTask();
  expect(
    await screen.findByRole("button", { name: "Flows from: Personal" }),
  ).toBeVisible();
});

it("starts from the repository when the organisation's flows were the last source chosen", async () => {
  localStorage.setItem("verdikt:flows-from", "organisation");
  openNewTask();

  expect(await screen.findByRole("option", { name: /^\/ship/u })).toBeVisible();
  await openSources();
  expect(
    (await screen.findAllByRole("menuitemradio")).map(
      ({ textContent }) => textContent,
    ),
  ).toEqual([
    expect.stringContaining("platform"),
    expect.stringContaining("widget"),
    expect.stringContaining("Personal"),
  ]);
});

it.each([
  [
    "its button",
    async () => {
      fireEvent.click(
        await screen.findByRole("link", { name: /^Continue with \/ship/u }),
      );
    },
  ],
  [
    "↵",
    async () => {
      await screen.findByRole("link", { name: /^Continue with \/ship/u });
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    },
  ],
])(
  "keeps the repository in the form of a personal flow continued with %s",
  async (_way, goOn) => {
    openNewTask({
      lastRepo: WIDGET.id,
      at: `/new-task?pick=${encodeURIComponent(MY_SHIP_ID)}&repo=${PLATFORM.id}`,
    });
    await goOn();

    expect(
      await screen.findByRole("button", { name: "Repository: platform" }),
    ).toBeVisible();
  },
);

it("changes the repository the address names when another is chosen in the prompt", async () => {
  const view = openNewTask({
    at: `/new-task?flow=none&repo=${PLATFORM.id}`,
  });
  fireEvent.pointerDown(
    await screen.findByRole("button", { name: "Repository: platform" }),
    { button: 0, ctrlKey: false },
  );
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: /^widget/u }),
  );

  expect(
    await screen.findByRole("button", { name: "Repository: widget" }),
  ).toBeVisible();
  expect(view.search()).toMatchObject({ flow: "none", repo: WIDGET.id });
});

it("lists the flows of the repository a picked flow lives in, whichever repository was used last", async () => {
  openNewTask({
    lastRepo: WIDGET.id,
    at: `/new-task?pick=${encodeURIComponent(SHIP_ID)}`,
  });

  expect(
    await screen.findByRole("link", { name: /^Continue with \/ship/u }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Flows from: platform" }),
  ).toBeVisible();
});

it("launches nothing with a flow whose repository Verdikt no longer has, and says so", async () => {
  openNewTask({
    lastRepo: WIDGET.id,
    repos: [WIDGET],
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });

  expect(
    screen.getByText(
      "/ship is not in widget. Choose the repository it lives in.",
    ),
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  expect(within(form).getByRole("button", { name: /^Launch/u })).toBeDisabled();
});

it("opens filled in like another start, asks for its secret again, and starts from its branch with its choices", async () => {
  const { change } = renderHook(useFlowFillActions).result.current;
  const token: FlowSummary["inputs"] = SHIP.inputs.map((input) => ({
    ...input,
    name: "token",
    label: "Token",
    types: ["text"],
    secret: true,
  }));
  const like = "0190a4c0-0000-7000-8000-0000000000cc";
  const startRef = "refs/remotes/origin/next";
  const detail = { ...SHIP, inputs: [...SHIP.inputs, ...token] };
  const choice = {
    model: "sonnet",
    effort: "low",
    permissionMode: "ask",
    fastMode: false,
  } as const;
  openNewTask({
    detail,
    listed: detail,
    startRef,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}&like=${like}`,
    before: () => {
      change(SHIP_ID, {
        text: "",
        values: { goal: "Fix the login" },
        like: {
          taskId: like,
          repoId: PLATFORM.id,
          branch: { ref: startRef, name: "origin/next" },
          choice,
          space: null,
          secrets: ["token"],
          stepsAgent: "codex",
          agents: ["codex"],
        },
      });
    },
  });

  const field = await screen.findByLabelText(/^Token/u);
  expect(field).toHaveValue("");
  await vi.waitFor(() => {
    expect(field).toHaveFocus();
  });
  expect(screen.getByText(/^Type Token again/u)).toBeVisible();
  expect(screen.getByLabelText(/^Goal/u)).toHaveValue("Fix the login");
  expect(
    screen.getByRole("button", { name: /^Start from: / }),
  ).toHaveTextContent("origin/next");

  fireEvent.change(field, { target: { value: "s3cret" } });
  fireEvent.click(screen.getByRole("button", { name: /^Launch/u }));

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        startRef,
        inputs: { goal: "Fix the login", token: "s3cret" },
        stepsAgent: "codex",
        session: expect.objectContaining(choice),
      }),
    );
  });
});

it("lists the skills of the agent that plays the steps, with its sign", async () => {
  openNewTask({
    detail: { ...SHIP, agents: ["codex"] },
    skills: [RETITLE],
    codexSkills: [{ ...RETITLE, name: "deploy" }],
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });

  await userEvent.type(
    await screen.findByRole("textbox", { name: /^Goal/u }),
    "/",
  );

  const list = screen.getByRole("listbox", { name: "Skills" });
  expect(within(list).getAllByRole("option")).toHaveLength(1);
  expect(list).toHaveTextContent("$deploy");
});

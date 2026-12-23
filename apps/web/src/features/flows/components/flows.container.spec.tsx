import type {
  ClaudeModels,
  CreatedTask,
  FlowDetail,
  FlowEntry,
  FlowGroups,
  FlowOpened,
  LocalDiscarded,
  OpenInList,
  Preferences,
} from "@repo/sdk";
import type { ChangeFlowInput } from "@repo/sdk/task";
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
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { FlowDetailContainer } from "~/features/flows/flow-detail.container";
import { FlowsListContainer } from "~/features/flows/flows-list.container";

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<FlowGroups>>(),
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail | null>>(),
  open: vi.fn<(input: { id: string }) => Promise<FlowOpened>>(),
  refresh: vi.fn<() => Promise<null>>(),
  discardLocal: vi.fn<(input: { id: string }) => Promise<LocalDiscarded>>(),
  changeFlow: vi.fn<(input: ChangeFlowInput) => Promise<CreatedTask>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      groups: () => host.groups(),
      get: (input) => host.get(input),
      open: (input) => host.open(input),
      discardLocal: (input) => host.discardLocal(input),
    },
    task: { changeFlow: (input) => host.changeFlow(input) },
    preference: { get: () => Promise.resolve(PREFERENCES) },
    claudeCode: { models: () => Promise.resolve(MODELS) },
    openIn: { list: () => Promise.resolve(OPEN_IN) },
    organisationPlugin: { refresh: () => host.refresh() },
  });
});

const OPEN_IN: OpenInList = {
  items: [
    { id: "zed", kind: "editor", name: "Zed", hidden: false },
    { id: "finder", kind: "finder", name: "Finder", hidden: false },
  ],
  detected: true,
};

const PREFERENCES: Preferences = {
  theme: "system",
  firstLaunch: "done",
  lastRepo: null,
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "claude",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  currentOrganisation: null,
};

const MODELS: ClaudeModels = {
  source: "aliases",
  hooksOff: false,
  models: [
    {
      value: "opus",
      displayName: "Opus",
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

const ROOT = "/code/platform";
const SHIP_ID = `project:${ROOT}:ship`;

const ORGANISATION_ID = "organisation::northwind:ship";

const ORGANISATION_GROUP: FlowGroups["groups"][number] = {
  kind: "organisation",
  repoPath: null,
  label: "Northwind",
  path: "northwind/agent-skills",
  flows: [
    {
      id: ORGANISATION_ID,
      token: "/northwind:ship",
      name: "northwind:ship",
      description: "Review then open the PR.",
      level: "organisation",
      repoPath: null,
      stepCount: 1,
      inputCount: 0,
      chain: ["northwind:review"],
      extension: ".yaml",
      launchable: true,
      problem: null,
      local: null,
      isNew: false,
    },
  ],
};

const SHIP_ENTRY: FlowEntry = {
  id: SHIP_ID,
  token: "/ship",
  name: "ship",
  description: "Research then build.",
  level: "project",
  repoPath: ROOT,
  stepCount: 2,
  inputCount: 3,
  chain: ["research", "implement"],
  extension: ".yaml",
  launchable: true,
  problem: null,
  local: null,
  isNew: false,
};

const GROUPS: FlowGroups = {
  groups: [
    {
      kind: "project",
      repoPath: ROOT,
      label: "platform",
      path: ".verdikt/flows/",
      flows: [SHIP_ENTRY],
    },
    {
      kind: "personal",
      repoPath: null,
      label: "Personal",
      path: "~/.verdikt/flows/",
      flows: [
        {
          id: "personal::solo",
          token: "/solo",
          name: "solo",
          description: null,
          level: "personal",
          repoPath: null,
          stepCount: 1,
          inputCount: 0,
          chain: ["deploy"],
          extension: ".yaml",
          launchable: false,
          problem: "Step 1 calls /deploy, a skill this repo does not have.",
          local: null,
          isNew: false,
        },
      ],
    },
  ],
};

const SHIP: FlowDetail = {
  id: SHIP_ID,
  token: "/ship",
  name: "ship",
  description: "Research then build.",
  level: "project",
  repoPath: ROOT,
  stepCount: 2,
  launchable: true,
  problem: null,
  local: null,
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5f60718" },
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  defaults: { model: null, effort: "high", permissions: "default" },
  problemDetail: null,
  localChanges: null,
  inputs: [],
  steps: [
    {
      id: "research",
      kind: "skill",
      next: [{ answer: null, to: "implement" }],
      skill: "research",
      args: null,
      description: "Map how the code works today.",
      transition: "goes-on",
      model: null,
      effort: null,
      problem: null,
      place: null,
      variantStep: false,
      listInput: null,
    },
    {
      id: "implement",
      kind: "skill",
      next: [{ answer: null, to: null }],
      skill: "implement",
      args: null,
      description: null,
      transition: "waits",
      model: null,
      effort: "medium",
      problem: null,
      place: null,
      variantStep: false,
      listInput: null,
    },
  ],
};

const ORGANISATION_SHIP: FlowDetail = {
  ...SHIP,
  id: ORGANISATION_ID,
  token: "/northwind:ship",
  name: "northwind:ship",
  description: "Review then open the PR.",
  level: "organisation",
  repoPath: null,
  stepCount: 1,
  source: null,
  label: "northwind/agent-skills",
  path: "flows/ship.yaml",
  defaults: { model: null, effort: "high", permissions: "default" },
  steps: [
    {
      id: "northwind:review",
      kind: "skill",
      next: [{ answer: null, to: null }],
      skill: "northwind:review",
      args: null,
      description: "Read the diff.",
      transition: "waits",
      model: null,
      effort: null,
      problem: null,
      place: null,
      variantStep: false,
      listInput: null,
    },
  ],
};

const INPUTS: FlowDetail["inputs"] = [
  {
    name: "goal",
    types: ["prompt"],
    required: true,
    default: null,
    label: null,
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
  {
    name: "issue",
    types: ["url", "text"],
    required: false,
    default: null,
    label: null,
    description: null,
    options: [],
    many: false,
    min: null,
    max: null,
    suggests: true,
    strict: false,
    secret: false,
    items: null,
    budget: null,
  },
  {
    name: "base",
    types: ["branch"],
    required: false,
    default: "main",
    label: null,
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
];

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.refresh.mockReset();
  host.refresh.mockResolvedValue(null);
  host.groups.mockReset();
  host.groups.mockResolvedValue(GROUPS);
  host.get.mockReset();
  host.get.mockResolvedValue(SHIP);
  host.open.mockReset();
  host.open.mockResolvedValue({
    name: "Zed",
    shown: "~/code/platform/.verdikt/flows/ship.yaml",
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="title" />
            <HeaderSlot name="actions" />
          </header>
          <Outlet />
        </HeaderSlotProvider>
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
          path: "/flows/",
          component: FlowsListContainer,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/$flowId",
          component: FlowDetailContainer,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/new/",
          component: () => <p>New flow form</p>,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/new-task",
          component: () => null,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/tasks/$taskId/sessions/$sessionId",
          component: () => null,
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    pathname: () => router.state.location.pathname,
    search: () => router.state.location.search,
  };
}

function detailOf(id: string): string {
  return `/flows/${encodeURIComponent(id)}`;
}

function rowOf(region: HTMLElement, token: string): HTMLElement {
  const row = within(region)
    .getAllByRole("link")
    .find((link) => within(link).queryByText(token, { exact: true }) !== null);
  if (row === undefined) {
    throw new Error(`No row for ${token}`);
  }
  return row;
}

it("lists the flows grouped by place, with the path of each group, the chain of skills, the inputs asked at launch and the count", async () => {
  renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  expect(platform).toHaveTextContent("platform.verdikt/flows/");
  expect(rowOf(platform, "/ship")).toHaveTextContent(
    "/shipResearch then build.researchimplement3 inputs",
  );
  const personal = screen.getByRole("region", { name: /^Personal/u });
  expect(rowOf(personal, "/solo")).toHaveTextContent(
    /^\/soloStep 1 calls \/deploy, a skill this repo does not have\.deploy$/u,
  );
  expect(screen.getByRole("banner")).toHaveTextContent("Flows2New flow");
});

it("marks a flow written in Verdikt New until its first launch, in place of its local draft badge", async () => {
  host.groups.mockResolvedValue({
    groups: GROUPS.groups.map((group) =>
      group.flows.includes(SHIP_ENTRY)
        ? {
            ...group,
            flows: [
              {
                ...SHIP_ENTRY,
                isNew: true,
                local: { files: 1, only: true, branch: "feat/ship" },
              },
            ],
          }
        : group,
    ),
  });
  renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  const row = rowOf(platform, "/ship");
  expect(within(row).getByText("New")).toBeInTheDocument();
  expect(within(row).queryByText("Local draft")).not.toBeInTheDocument();
});

it("opens the New flow form from the header", async () => {
  const user = userEvent.setup();
  const view = renderAt("/flows");

  await user.click(await screen.findByRole("link", { name: "New flow" }));

  await vi.waitFor(() => {
    expect(view.pathname()).toBe("/flows/new");
  });
});

it("says one input in the singular", async () => {
  host.groups.mockResolvedValue({
    groups: GROUPS.groups.map((group) =>
      group.flows.includes(SHIP_ENTRY)
        ? { ...group, flows: [{ ...SHIP_ENTRY, inputCount: 1 }] }
        : group,
    ),
  });
  renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  expect(rowOf(platform, "/ship")).toHaveTextContent(/1 input$/u);
});

it("starts a new task with a flow from the New task its row shows, the flow already chosen", async () => {
  const user = userEvent.setup();
  const view = renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  await user.click(within(platform).getByRole("link", { name: "New task" }));

  await vi.waitFor(() => {
    expect(view.pathname()).toBe("/new-task");
  });
  expect(view.search()).toEqual({ flow: SHIP_ID });
});

it("shows no New task on the row of a flow that cannot start", async () => {
  renderAt("/flows");

  const personal = await screen.findByRole("region", { name: /^Personal/u });
  expect(
    within(personal).queryByRole("link", { name: "New task" }),
  ).not.toBeInTheDocument();
});

it("says there is no flow yet when no place has one", async () => {
  host.groups.mockResolvedValue({ groups: [] });
  renderAt("/flows");

  expect(await screen.findByText(/^No flow yet\./u)).toBeInTheDocument();
});

it("offers no way to write a flow from the list", async () => {
  renderAt("/flows");

  await screen.findByRole("region", { name: /^platform/u });
  expect(
    screen.queryByRole("button", { name: "New flow" }),
  ).not.toBeInTheDocument();
});

it("shows a flow read-only: breadcrumb, name, description, place, defaults and steps with what joins them", async () => {
  renderAt(detailOf(SHIP_ID));

  expect(
    await screen.findByRole("heading", { level: 1, name: "/ship" }),
  ).toBeVisible();
  expect(
    screen.getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("Flowsship");
  expect(screen.getByText("Research then build.")).toBeVisible();
  expect(screen.getByText("platform · .verdikt/flows/ship.yaml")).toBeVisible();
  expect(screen.getByText("High · Default permissions")).toBeVisible();
  const steps = screen.getByRole("list", { name: "Steps" });
  expect(steps).toHaveTextContent(
    "1/researchMap how the code works today.HighSessionGoes on by itself2/implementMediumSession",
  );
  expect(
    screen.queryByRole("list", { name: "Inputs" }),
  ).not.toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: "Open in Zed" }),
  ).toBeVisible();
  expect(screen.getAllByRole("textbox")).toEqual([
    screen.getByLabelText("What to change in /ship"),
  ]);
  expect(
    within(screen.getByRole("main", { name: "Flow" }))
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Open in Zed", "Ask Claude"]);
});

it("lists the inputs a flow asks at launch, with their types and whether each is required, optional or has a default", async () => {
  host.get.mockResolvedValue({ ...SHIP, inputs: INPUTS });
  renderAt(detailOf(SHIP_ID));

  const inputs = await screen.findByRole("list", { name: "Inputs" });
  expect(
    within(inputs)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    "goalpromptrequired",
    "issue[url, text]optional",
    "basebranchdefault main",
  ]);
  expect(screen.getByRole("region", { name: /^Inputs/u })).toHaveTextContent(
    /^Inputs3/u,
  );
});

it("names a script step by its script, as a script, with no model", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    steps: SHIP.steps.map((step, index) =>
      index === 0
        ? step
        : {
            ...step,
            id: "test",
            kind: "script",
            skill: "./scripts/test.sh",
            effort: null,
          },
    ),
  });
  renderAt(detailOf(SHIP_ID));

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(within(steps).getAllByRole("listitem").at(-1)).toHaveTextContent(
    /^2\.\/scripts\/test\.shScriptTest$/u,
  );
});

it("shows a step's args under its skill, as written in the file", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    steps: SHIP.steps.map((step, index) =>
      index === 0 ? { ...step, args: "create-research $ARGUMENTS" } : step,
    ),
  });
  renderAt(detailOf(SHIP_ID));

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(steps).toHaveTextContent(
    "1/researchcreate-research $ARGUMENTSMap how the code works today.",
  );
});

it("opens the file of a flow its repo does not host on GitHub in the default editor", async () => {
  renderAt(detailOf(SHIP_ID));

  fireEvent.click(await screen.findByRole("button", { name: "Open in Zed" }));

  await vi.waitFor(() => {
    expect(host.open).toHaveBeenCalledWith({ id: SHIP_ID });
  });
});

it("marks a flow written in a .yml file, and shows the flow problem of each flow that is not launchable in red", async () => {
  host.groups.mockResolvedValue({
    groups: [
      {
        kind: "project",
        repoPath: ROOT,
        label: "platform",
        path: ".verdikt/flows/",
        flows: [
          { ...SHIP_ENTRY, extension: ".yml" },
          {
            ...SHIP_ENTRY,
            id: `project:${ROOT}:typo`,
            token: "/typo",
            name: "typo",
            description: null,
            stepCount: 0,
            chain: [],
            launchable: false,
            problem: "Line 3: unknown key stpes. Did you mean steps?",
          },
        ],
      },
    ],
  });
  renderAt("/flows");

  const platformRegion = await screen.findByRole("region", {
    name: /^platform/u,
  });
  const ship = rowOf(platformRegion, "/ship");
  const typo = rowOf(platformRegion, "/typo");
  expect(ship).toHaveTextContent("/ship.ymlResearch then build.");
  expect(
    within(typo ?? document.body).getByText(
      "Line 3: unknown key stpes. Did you mean steps?",
    ),
  ).toHaveClass("text-destructive");
});

it("marks a flow only the working tree has as a local draft, in the list and on its page", async () => {
  host.groups.mockResolvedValue({
    groups: [
      {
        kind: "project",
        repoPath: ROOT,
        label: "platform",
        path: ".verdikt/flows/",
        flows: [
          {
            ...SHIP_ENTRY,
            local: { files: 1, only: true, branch: "feat/ship" },
          },
        ],
      },
    ],
  });
  renderAt("/flows");

  const platformRegion = await screen.findByRole("region", {
    name: /^platform/u,
  });
  expect(rowOf(platformRegion, "/ship")).toHaveTextContent("/shipLocal draft");
});

it("marks a local draft on its page", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    local: { files: 1, only: true, branch: "feat/ship" },
  });
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  expect(screen.getByText("Local draft")).toBeInTheDocument();
});

const LOCAL_SHIP: FlowDetail = {
  ...SHIP,
  local: { files: 2, only: false, branch: "feat/ship" },
  localChanges: {
    files: [
      {
        path: ".verdikt/flows/ship.yaml",
        change: "changed",
        diff: {
          added: 1,
          removed: 1,
          lines: [
            { change: "same", before: 1, after: 1, text: "steps:" },
            { change: "removed", before: 2, after: null, text: "  - research" },
            { change: "added", before: null, after: 2, text: "  - plan" },
          ],
        },
      },
      { path: "scripts/judge.sh", change: "new", diff: null },
    ],
    stepCount: 3,
    problem: null,
    problemDetail: null,
  },
};

it("shows the local changes of a flow beside its base: the files that differ, the diff of each and the check result", async () => {
  host.get.mockResolvedValue(LOCAL_SHIP);
  renderAt(detailOf(SHIP_ID));

  const section = await screen.findByRole("region", { name: "Local changes" });
  expect(section).toHaveTextContent("not pushed · differs from origin/main");
  expect(section).toHaveTextContent("Flow check passed · 3 steps");
  const files = within(section).getByRole("group", { name: "Files" });
  expect(files).toHaveTextContent(".verdikt/flows/ship.yaml+1 −1");
  expect(files).toHaveTextContent("scripts/judge.shnew");
  expect(screen.getByText("origin/main · a1b2c3d")).toHaveTextContent(
    /^origin\/main · a1b2c3d · local changes in 2 files$/u,
  );

  await userEvent.click(within(files).getByRole("button", { name: /judge/ }));
  expect(section).toHaveTextContent("scripts/judge.sh has no text to show.");
});

it("discards a flow's local changes once the dialog is confirmed", async () => {
  host.get.mockResolvedValue(LOCAL_SHIP);
  host.discardLocal.mockResolvedValue({ restored: 1, deleted: 1 });
  renderAt(detailOf(SHIP_ID));

  await userEvent.click(
    await screen.findByRole("button", { name: "Discard local changes" }),
  );
  expect(
    await screen.findByText("Discard the local changes to /ship?"),
  ).toBeVisible();
  expect(host.discardLocal).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole("button", { name: /^Discard(?! local)/ }),
  );

  expect(host.discardLocal).toHaveBeenCalledWith({ id: SHIP_ID });
});

it("offers no discard for a local draft, which the base ref lacks", async () => {
  host.get.mockResolvedValue({
    ...LOCAL_SHIP,
    local: { files: 2, only: true, branch: "feat/ship" },
  });
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("region", { name: "Local changes" });
  expect(
    screen.queryByRole("button", { name: "Discard local changes" }),
  ).not.toBeInTheDocument();
});

it("shows no local changes for a flow its working tree does not change", async () => {
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  expect(
    screen.queryByRole("region", { name: "Local changes" }),
  ).not.toBeInTheDocument();
});

it("asks Claude to change a project flow in a new task on the checkout, and opens its session", async () => {
  host.changeFlow.mockResolvedValue({
    id: "t1",
    sessionId: "s1",
  } as unknown as CreatedTask);
  const view = renderAt(detailOf(SHIP_ID));

  const field = await screen.findByLabelText("What to change in /ship");
  const ask = screen.getByRole("button", { name: "Ask Claude" });
  expect(ask).toBeDisabled();
  await userEvent.type(field, "Add a judge step after review");
  await vi.waitFor(() => {
    expect(ask).toBeEnabled();
  });
  await userEvent.click(ask);

  expect(host.changeFlow).toHaveBeenCalledWith(
    expect.objectContaining({
      flowId: SHIP_ID,
      request: "Add a judge step after review",
      orgId: null,
      session: expect.objectContaining({ model: "opus", effort: "high" }),
    }),
  );
  const [input] = host.changeFlow.mock.calls[0] ?? [];
  await vi.waitFor(() => {
    expect(view.pathname()).toBe(
      `/tasks/${input?.id ?? ""}/sessions/${input?.session.id ?? ""}`,
    );
  });
});

it("asks for one change when the button is clicked twice at once", async () => {
  host.changeFlow.mockReturnValue(new Promise(() => undefined));
  renderAt(detailOf(SHIP_ID));
  const field = await screen.findByLabelText("What to change in /ship");
  const ask = screen.getByRole("button", { name: "Ask Claude" });
  await userEvent.type(field, "Add a judge step");
  await vi.waitFor(() => {
    expect(ask).toBeEnabled();
  });

  act(() => {
    ask.click();
    ask.click();
  });

  await vi.waitFor(() => {
    expect(host.changeFlow).toHaveBeenCalled();
  });
  expect(host.changeFlow).toHaveBeenCalledTimes(1);
});

it("offers no change to an organisation flow", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    id: ORGANISATION_ID,
    level: "organisation",
    repoPath: null,
  });
  renderAt(detailOf(ORGANISATION_ID));

  await screen.findByRole("heading", { level: 1 });
  expect(
    screen.queryByRole("button", { name: "Ask Claude" }),
  ).not.toBeInTheDocument();
});

it("says which base ref and commit a project flow was read from, or that it was read from the working tree", async () => {
  renderAt(detailOf(SHIP_ID));

  expect(await screen.findByText("origin/main · a1b2c3d")).toBeInTheDocument();
});

it("says a project flow was read from the working tree when the repo has no base ref", async () => {
  host.get.mockResolvedValue({ ...SHIP, source: { kind: "working-tree" } });
  renderAt(detailOf(SHIP_ID));

  expect(await screen.findByText("working tree")).toBeInTheDocument();
});

it("shows the flow problem of a file the format refuses, with its file, line and excerpt, instead of its defaults and steps", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    launchable: false,
    problem: "Line 3: unknown key stpes. Did you mean steps?",
    defaults: { model: null, effort: null, permissions: null },
    steps: [],
    problemDetail: {
      reason: "Unknown key `stpes`. Did you mean `steps`?",
      files: ["ship.yaml"],
      place: {
        line: 3,
        column: null,
        excerpt: [
          { number: 1, text: "description: Research then build.", mark: null },
          { number: 2, text: "effort: high", mark: null },
          { number: 3, text: "stpes:", mark: { start: 0, end: 5 } },
          { number: 4, text: "  - skill: research", mark: null },
        ],
      },
    },
  });
  renderAt(detailOf(SHIP_ID));

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(problem).toHaveTextContent(
    "Unknown key stpes. Did you mean steps?ship.yaml · line 3",
  );
  expect(
    within(problem).getByText("stpes", { selector: "code" }),
  ).toBeVisible();
  const lines = within(problem).getByRole("list", {
    name: "Lines of ship.yaml",
  });
  expect(within(lines).getAllByRole("listitem")).toHaveLength(4);
  expect(within(lines).getAllByRole("listitem")[2]).toHaveAttribute(
    "aria-current",
    "true",
  );
  expect(problem).toHaveTextContent(
    "Fix the file: the steps come back on their own.",
  );
  expect(screen.queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
  expect(screen.queryByText("Default for every step")).not.toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: "Open in Zed" }),
  ).toBeVisible();
});

it("shows the column of a YAML error", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    steps: [],
    problemDetail: {
      reason:
        "The YAML is not valid: nested mappings are not allowed in compact mappings.",
      files: ["ship.yaml"],
      place: {
        line: 4,
        column: 17,
        excerpt: [
          {
            number: 4,
            text: "    transition: waits: true",
            mark: { start: 16, end: 27 },
          },
        ],
      },
    },
  });
  renderAt(detailOf(SHIP_ID));

  expect(
    await screen.findByText("ship.yaml · line 4, column 17"),
  ).toBeVisible();
});

it("names only the file of a flow problem that has no line, with no lines to show", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    launchable: false,
    steps: [],
    problemDetail: {
      reason: "The flow has no step.",
      files: ["ship.yaml"],
      place: null,
    },
  });
  renderAt(detailOf(SHIP_ID));

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(problem).toHaveTextContent(
    "The flow has no step.ship.yamlFix the file: the steps come back on their own.",
  );
  expect(
    within(problem).queryByRole("list", { name: "Lines of ship.yaml" }),
  ).not.toBeInTheDocument();
});

it("names both files of a flow that has a .yaml and a .yml file, and asks to delete one", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    launchable: false,
    steps: [],
    problemDetail: {
      reason: "Both `ship.yaml` and `ship.yml` exist. Keep one.",
      files: ["ship.yaml", "ship.yml"],
      place: null,
    },
  });
  renderAt(detailOf(SHIP_ID));

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(problem).toHaveTextContent(
    "Both ship.yaml and ship.yml exist. Keep one.ship.yamlship.ymlDelete one of these files: the steps come back on their own.",
  );
  expect(problem).not.toHaveTextContent("Fix the file");
});

it("says the flow is gone when no flow has its id", async () => {
  host.get.mockResolvedValue(null);
  renderAt(detailOf("personal::gone"));

  expect(
    await screen.findByText("This flow is no longer there."),
  ).toBeInTheDocument();
});

it("lists the organisation's flows first, under its name and repository, and fetches its plugin", async () => {
  host.groups.mockResolvedValue({
    groups: [ORGANISATION_GROUP, ...GROUPS.groups],
  });
  renderAt("/flows");

  const regions = await screen.findAllByRole("region");
  expect(regions[0]).toHaveAccessibleName(/^Northwind/u);
  expect(regions[0]).toHaveTextContent("Northwindnorthwind/agent-skills");
  expect(
    rowOf(regions[0] ?? document.body, "/northwind:ship"),
  ).toHaveTextContent(
    "/northwind:shipReview then open the PR.northwind:review",
  );
  expect(host.refresh).toHaveBeenCalledTimes(1);
});

it("shows an organisation flow read-only, opened in the editor and never edited on GitHub", async () => {
  host.get.mockResolvedValue(ORGANISATION_SHIP);
  renderAt(detailOf(ORGANISATION_ID));

  expect(
    await screen.findByRole("heading", { level: 1, name: "/northwind:ship" }),
  ).toBeVisible();
  expect(screen.getByText("Review then open the PR.")).toBeVisible();
  expect(
    screen.getByText("northwind/agent-skills · flows/ship.yaml"),
  ).toBeVisible();
  expect(screen.getByText("High · Default permissions")).toBeVisible();
  expect(screen.getByText("/northwind:review")).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  await screen.findByRole("button", { name: "Open in Zed" });
  expect(
    screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent),
  ).toEqual(["More actions", "Open in Zed"]);
  expect(screen.queryByText("Edit on GitHub")).not.toBeInTheDocument();
});

it("opens a flow in the editor from the right click on its row, after starting a new task with it", async () => {
  renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  const menu = await vi.waitFor(() => {
    fireEvent.contextMenu(rowOf(platform, "/ship"));
    return screen.getByRole("menu");
  });
  await vi.waitFor(() => {
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["New task with /ship", "Open in editor"]);
  });

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Open in editor" }),
  );

  await vi.waitFor(() => {
    expect(host.open).toHaveBeenCalledWith({ id: SHIP_ID });
  });
});

it("starts a new task with a flow from the right click on its row, the flow already chosen", async () => {
  const view = renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  const menu = await vi.waitFor(() => {
    fireEvent.contextMenu(rowOf(platform, "/ship"));
    return screen.getByRole("menu");
  });
  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "New task with /ship" }),
  );

  await vi.waitFor(() => {
    expect(view.pathname()).toBe("/new-task");
  });
  expect(view.search()).toEqual({ flow: SHIP_ID });
});

it("offers no new task with a flow that cannot start", async () => {
  renderAt("/flows");

  const personal = await screen.findByRole("region", { name: /^Personal/u });
  const menu = await vi.waitFor(() => {
    fireEvent.contextMenu(rowOf(personal, "/solo"));
    return screen.getByRole("menu");
  });
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Open in editor"]);
});

it("opens a flow in the editor from the … of its page", async () => {
  renderAt(detailOf(SHIP_ID));

  fireEvent.pointerDown(
    await screen.findByRole("button", { name: "More actions" }),
    { button: 0, ctrlKey: false },
  );

  const menu = await screen.findByRole("menu");
  await vi.waitFor(() => {
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["New task with /ship", "Open in editor"]);
  });

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Open in editor" }),
  );

  await vi.waitFor(() => {
    expect(host.open).toHaveBeenCalledWith({ id: SHIP_ID });
  });
});

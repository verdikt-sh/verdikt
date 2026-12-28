import type {
  AddedRepo,
  AgentModels,
  FlowDeletionRead,
  FlowDetail,
  FlowEntry,
  FlowGroups,
  FlowOpened,
  DiscardFlowFilesInput,
  LocalDiscarded,
  OpenInList,
  RepoList,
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
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { preferencesShowing } from "~/__tests__/server-state";
import { toolGroups, toolRepoId, toolSummary } from "~/__tests__/tools";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { FlowDetailContainer } from "~/features/flows/flow-detail.container";
import { FlowsListContainer } from "~/features/flows/flows-list.container";
import { validateFlowSearch } from "~/lib/flow-search";

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<FlowGroups>>(),
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail | null>>(),
  open: vi.fn<(input: { id: string }) => Promise<FlowOpened>>(),
  discardLocal:
    vi.fn<(input: DiscardFlowFilesInput) => Promise<LocalDiscarded>>(),
  deletion: vi.fn<(input: { id: string }) => Promise<FlowDeletionRead>>(),
  remove: vi.fn<(input: DiscardFlowFilesInput) => Promise<LocalDiscarded>>(),
  repos: vi.fn<() => Promise<RepoList>>(),
  addRepo: vi.fn<() => Promise<AddedRepo>>(),
  disconnect: vi.fn<(input: { repoId: string }) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      groups: () => host.groups(),
      get: (input) => host.get(input),
      open: (input) => host.open(input),
      discardLocal: (input) => host.discardLocal(input),
      deletion: (input) => host.deletion(input),
      delete: (input) => host.remove(input),
    },
    repo: {
      list: () => host.repos(),
      add: () => host.addRepo(),
      disconnect: (input) => host.disconnect(input),
    },
    tool: { groups: () => Promise.resolve(TOOLS) },
    agentProvider: { models: () => Promise.resolve(MODELS) },
    preference: { get: () => Promise.resolve(preferencesShowing(null)) },
    openIn: { list: () => Promise.resolve(OPEN_IN) },
  });
});

const OPEN_IN: OpenInList = {
  items: [
    { id: "zed", kind: "editor", name: "Zed", hidden: false },
    { id: "finder", kind: "finder", name: "Finder", hidden: false },
  ],
  detected: true,
};

const TOOLS = toolGroups({
  platform: [
    toolSummary({ name: "videos/search" }),
    toolSummary({ name: "videos/details" }),
    toolSummary({ name: "stats/median" }),
    toolSummary({ name: "stats/share" }),
  ],
});

const MODELS: AgentModels = {
  complete: false,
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

const SHIP_ENTRY: FlowEntry = {
  id: SHIP_ID,
  token: "/ship",
  name: "ship",
  description: "Research then build.",
  level: "project",
  repoPath: ROOT,
  stepCount: 2,
  inputCount: 3,
  chain: [
    { label: "research", path: null },
    { label: "implement", path: null },
  ],
  extension: ".yaml",
  notReadyIn: [],
  launchAsk: "text",
  inputs: [],
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
};

const GROUPS: FlowGroups = {
  groups: [
    {
      kind: "project",
      repoPath: ROOT,
      label: "platform",
      path: ".verdikt/flows/",
      baseRefMissing: false,
      flows: [SHIP_ENTRY],
    },
    {
      kind: "personal",
      repoPath: null,
      label: "Personal",
      path: "~/.verdikt/flows/",
      baseRefMissing: false,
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
          chain: [{ label: "deploy", path: null }],
          extension: ".yaml",
          notReadyIn: [],
          launchAsk: "text",
          inputs: [],
          onCheckout: false,
          launchable: false,
          problem: "Step 1 calls /deploy, a skill this repo does not have.",
          local: null,
          deletedLocally: false,
          labels: [],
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
  launchAsk: "text",
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5f60718" },
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  modelsAsked: [],
  defaults: {
    model: null,
    effort: "high",
    permissions: "default",
    trustTools: false,
  },
  agents: ["claude"],
  problemDetail: null,
  deletable: false,
  notReadyIn: [],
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
      takesLaunchText: false,
      agent: null,
      with: null,
      arguments: null,
      tools: [],
      confirm: false,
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
      takesLaunchText: false,
      agent: null,
      with: null,
      arguments: null,
      tools: [],
      confirm: false,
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

const PLATFORM = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
  firstName: "ada",
  root: ROOT,
  startBranch: null,
};

beforeEach(() => {
  host.repos.mockReset();
  host.repos.mockResolvedValue({ repos: [PLATFORM] });
  host.addRepo.mockReset();
  host.disconnect.mockReset();
  host.disconnect.mockResolvedValue(null);
  host.remove.mockReset();
  host.remove.mockResolvedValue({ restored: 0, deleted: 1, kept: 0 });
  host.deletion.mockReset();
  host.deletion.mockResolvedValue({ files: [] });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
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
          validateSearch: validateFlowSearch,
          component: FlowDetailContainer,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/tools/$",
          component: () => null,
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
  expect(screen.getByRole("banner")).toHaveTextContent(
    "FlowsAdd repositoryNew flow",
  );
  const tabs = screen.getByRole("tablist", { name: "Flows and tools" });
  expect(within(tabs).getByRole("tab", { name: "Flows 2" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(within(tabs).getByRole("tab", { name: "Tools 4" })).toHaveAttribute(
    "href",
    "/flows/tools",
  );
});

it("names a script by its file and a sub-flow by its name in the chain of a flow", async () => {
  host.groups.mockResolvedValue({
    groups: GROUPS.groups.map((group) => ({
      ...group,
      flows: group.flows.map((flow) => ({
        ...flow,
        chain: [
          {
            label: "triage.sh",
            path: "./.verdikt/scripts/tests/triage.sh",
          },
          { label: "ask", path: null },
          { label: "child", path: null },
        ],
      })),
    })),
  });
  renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  expect(
    within(rowOf(platform, "/ship")).getByLabelText(
      "Steps: triage.sh, ask, child",
    ),
  ).toHaveTextContent("triage.shaskchild");
});

it.each([
  {
    badge: "New",
    why: "Only on this computer: not on the main branch of the remote yet.",
    flow: {
      local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
    },
  },
  {
    badge: "local changes",
    why: "This working tree differs from the base ref: New task runs the base unless you pick the branch of your checkout.",
    flow: {
      local: { files: 1, only: false, outdated: false, branch: "feat/ship" },
    },
  },
  {
    badge: "Deleted locally",
    why: "You deleted this flow on this computer. It is still on the main branch of the remote, and runs from there until you push.",
    flow: { deletedLocally: true },
  },
])(
  "marks a flow $badge in the list and on its page, and says why on hover",
  async ({ badge, why, flow }) => {
    host.groups.mockResolvedValue({
      groups: GROUPS.groups.map((group) =>
        group.flows.includes(SHIP_ENTRY)
          ? { ...group, flows: [{ ...SHIP_ENTRY, ...flow }] }
          : group,
      ),
    });
    host.get.mockResolvedValue({ ...SHIP, ...flow });
    renderAt("/flows");
    const platform = await screen.findByRole("region", { name: /^platform/u });
    expect(within(rowOf(platform, "/ship")).getByText(badge)).toHaveAttribute(
      "title",
      why,
    );

    await userEvent
      .setup()
      .click(within(platform).getByRole("link", { name: /^\/ship/u }));

    await screen.findByRole("heading", { level: 1, name: "/ship" });
    expect(screen.getByText(badge)).toHaveAttribute("title", why);
  },
);

it("marks nothing on a flow the base ref dropped since the checkout left it", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    local: { files: 1, only: true, outdated: true, branch: "feat/ship" },
  });
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  expect(screen.queryByText("New")).not.toBeInTheDocument();
});

it("gives the whole path of a script step on hover, whose name the list cuts to its file", async () => {
  host.groups.mockResolvedValue({
    groups: GROUPS.groups.map((group) =>
      group.flows.includes(SHIP_ENTRY)
        ? {
            ...group,
            flows: [
              {
                ...SHIP_ENTRY,
                chain: [{ label: "build.sh", path: "scripts/build.sh" }],
              },
            ],
          }
        : group,
    ),
  });
  renderAt("/flows");

  expect(await screen.findByText("build.sh")).toHaveAttribute(
    "title",
    "scripts/build.sh",
  );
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
  expect(await screen.findByText(/High · Default permissions$/u)).toBeVisible();
  expect(screen.queryByText(/^Trusts its tools/u)).not.toBeInTheDocument();
  const steps = screen.getByRole("list", { name: "Steps" });
  expect(steps).toHaveTextContent(
    "1/researchMap how the code works today.Opus · HighSessionGoes on by itself2/implementOpus · MediumSession",
  );
  expect(
    screen.queryByRole("list", { name: "Inputs" }),
  ).not.toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: "Open in Zed" }),
  ).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(
    within(screen.getByRole("main", { name: "Flow" }))
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Open in Zed"]);
});

it("shows a flow opened from New task at its start branch, and offers no change to it there", async () => {
  const startRef = "refs/remotes/origin/next";
  host.get.mockResolvedValue({
    ...SHIP,
    source: { kind: "base", ref: "origin/next", commit: "08d546c" },
    steps: SHIP.steps.map((step) => ({
      ...step,
      kind: "script",
      skill: "./scripts/test.sh",
    })),
  });
  renderAt(`${detailOf(SHIP_ID)}?startRef=${encodeURIComponent(startRef)}`);

  expect(
    await screen.findByText(
      "platform · .verdikt/flows/ship.yaml · origin/next",
    ),
  ).toBeVisible();
  expect(host.get).toHaveBeenCalledWith(expect.objectContaining({ startRef }));
  expect(screen.getAllByText("Script").length).toBeGreaterThan(0);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("marks a flow not launched yet New beside its title", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
  });
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  expect(screen.getByText("New")).toBeVisible();
  expect(screen.queryByText("Local draft")).not.toBeInTheDocument();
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
    "goalLong textRequired",
    "issueLink or textOptional",
    "baseBranchDefault main",
  ]);
  expect(screen.getByRole("region", { name: /^Inputs/u })).toHaveTextContent(
    /^InputsAsked when you launch it/u,
  );
});

it("lists the labels a flow puts on its task, and where each comes from", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    inputs: INPUTS,
    labels: [
      { key: "project", value: { kind: "text", text: "reports" } },
      { key: "internal", value: { kind: "text", text: null } },
      { key: "client", value: { kind: "input", name: "goal" } },
      {
        key: "owner",
        value: { kind: "output", step: "research", key: "owner" },
      },
    ],
  });
  renderAt(detailOf(SHIP_ID));

  const labels = await screen.findByRole("list", { name: "Labels" });
  expect(
    within(labels)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    "projectreports",
    "internal",
    "clientfrom the input goal",
    "ownerfound by research",
  ]);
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
    /^2test\.\/scripts\/test\.shScriptTest$/u,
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
    /^1\/researchMap how the code works today\..*Sessioncreate-research \$ARGUMENTS/u,
  );
});

it("says the whole error of a step under it, beside its description", async () => {
  const problem = "Calls /gone, a skill this repo does not have.";
  host.get.mockResolvedValue({
    ...SHIP,
    steps: SHIP.steps.map((step, index) =>
      index === 0 ? { ...step, problem } : step,
    ),
  });
  renderAt(detailOf(SHIP_ID));

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(within(steps).getByText(problem)).toHaveClass("line-clamp-2");
  expect(steps).toHaveTextContent("Map how the code works today.");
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
        baseRefMissing: false,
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
            launchAsk: "text",
            inputs: [],
            onCheckout: false,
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

const LOCAL_SHIP: FlowDetail = {
  ...SHIP,
  local: { files: 2, only: false, outdated: false, branch: "feat/ship" },
  deletedLocally: false,
  labels: [],
  deletable: false,
  notReadyIn: [],
  localChanges: {
    files: [
      {
        path: ".verdikt/flows/ship.yaml",
        change: "changed",
        discarded: true,
        digest: "d1",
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
      {
        path: "scripts/judge.sh",
        change: "new",
        discarded: true,
        digest: "d1",
        diff: null,
      },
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

  await userEvent.click(within(files).getByRole("button", { name: /judge/ }));
  expect(section).toHaveTextContent("scripts/judge.sh has no text to show.");
});

it("opens on the text of the change when only a script or a skill of the flow differs, whose steps are the same", async () => {
  host.get.mockResolvedValue({
    ...LOCAL_SHIP,
    localChanges: {
      files: [
        {
          path: ".claude/skills/plan/SKILL.md",
          change: "new",
          discarded: true,
          digest: "d1",
          diff: null,
        },
      ],
      stepCount: 3,
      problem: null,
      problemDetail: null,
    },
  });
  renderAt(detailOf(SHIP_ID));

  const section = await screen.findByRole("region", { name: "Local changes" });
  expect(section).toHaveTextContent(
    ".claude/skills/plan/SKILL.md has no text to show.",
  );
});

it("discards a flow's local changes once the dialog is confirmed", async () => {
  host.get.mockResolvedValue(LOCAL_SHIP);
  host.discardLocal.mockResolvedValue({ restored: 1, deleted: 1, kept: 0 });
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

  expect(host.discardLocal).toHaveBeenCalledWith({
    id: SHIP_ID,
    files: [
      { path: ".verdikt/flows/ship.yaml", change: "changed", digest: "d1" },
      { path: "scripts/judge.sh", change: "new", digest: "d1" },
    ],
  });
});

it("marks the files Discard keeps, and offers no Discard when it would touch none", async () => {
  host.get.mockResolvedValue({
    ...LOCAL_SHIP,
    localChanges: {
      files: [
        {
          path: ".claude/skills/plan/SKILL.md",
          change: "deleted",
          discarded: false,
          digest: "d1",
          diff: null,
        },
      ],
      stepCount: 3,
      problem: null,
      problemDetail: null,
    },
  });
  renderAt(detailOf(SHIP_ID));

  const section = await screen.findByRole("region", { name: "Local changes" });
  expect(
    within(section).getByRole("group", { name: "Files" }),
  ).toHaveTextContent(".claude/skills/plan/SKILL.mddeleted · left as is");
  expect(
    screen.queryByRole("button", { name: "Discard local changes" }),
  ).not.toBeInTheDocument();
});

it("shows a flow the base ref lacks like any other, with no local changes to compare", async () => {
  host.get.mockResolvedValue({
    ...LOCAL_SHIP,
    local: { files: 2, only: true, outdated: false, branch: "feat/ship" },
    deletedLocally: false,
    labels: [],
  });
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  expect(
    screen.queryByRole("region", { name: "Local changes" }),
  ).not.toBeInTheDocument();
});

it("says on the page of a flow that it trusts its tools", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    defaults: { ...SHIP.defaults, trustTools: true },
  });
  renderAt(detailOf(SHIP_ID));
  expect(
    await screen.findByText("New and changed ones run without asking you"),
  ).toBeVisible();
  expect(screen.getByText(/^Trusts its tools/u)).toBeVisible();
});

it("shows no local changes for a flow its working tree does not change", async () => {
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  expect(
    screen.queryByRole("region", { name: "Local changes" }),
  ).not.toBeInTheDocument();
});

it("shows the flow problem of a file the format refuses, with its file, line and excerpt, instead of its defaults and steps", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    launchAsk: "text",
    inputs: [],
    onCheckout: false,
    launchable: false,
    problem: "Line 3: unknown key stpes. Did you mean steps?",
    defaults: {
      model: null,
      effort: null,
      permissions: null,
      trustTools: false,
    },
    stepCount: 0,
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

it("frames the error of a step above the steps, which stay in view, with its line and Fix with Claude", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    launchable: false,
    problem: "Line 3: step 1 calls /gone, a skill this repo does not have.",
    problemDetail: {
      reason: "Step 1 calls /gone, a skill this repo does not have.",
      files: ["ship.yaml"],
      place: {
        line: 3,
        column: null,
        excerpt: [
          { number: 3, text: "  - skill: gone", mark: { start: 11, end: 15 } },
        ],
      },
    },
  });
  renderAt(detailOf(SHIP_ID));

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(problem).toHaveTextContent("ship.yaml · line 3");
  expect(problem).toHaveTextContent(
    "The flow cannot be launched until this is fixed.",
  );
  expect(
    await within(problem).findByRole("button", { name: "Fix with Claude" }),
  ).toBeVisible();
  expect(screen.getByRole("list", { name: "Steps" })).toBeVisible();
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
    launchAsk: "text",
    inputs: [],
    onCheckout: false,
    launchable: false,
    stepCount: 0,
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
    launchAsk: "text",
    inputs: [],
    onCheckout: false,
    launchable: false,
    stepCount: 0,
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

it("names the repositories a personal flow is not ready in, on its row and with the reason on its page", async () => {
  const problem =
    "Step 1 gives the agent the MCP server notes, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares.";
  const notReadyIn = [
    { repo: "billing", repoPath: "/code/billing", problem },
    { repo: "docs", repoPath: "/code/docs", problem },
  ];
  host.groups.mockResolvedValue({
    groups: GROUPS.groups.map((group) => ({
      ...group,
      flows: group.flows.map((flow) =>
        flow.level === "personal"
          ? { ...flow, launchable: true, problem: null, notReadyIn }
          : flow,
      ),
    })),
  });
  host.get.mockResolvedValue({ ...SHIP, notReadyIn });
  renderAt("/flows");

  const personal = await screen.findByRole("region", { name: /^Personal/u });
  const row = rowOf(personal, "/solo");
  expect(row).toHaveTextContent("Not ready in billing, docs");
  fireEvent.click(row);

  const repos = await screen.findByRole("list", { name: "Not ready in" });
  expect(
    within(repos)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([`Not ready in billing${problem}`, `Not ready in docs${problem}`]);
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

function groupOf(label: string): FlowGroups["groups"][number] {
  return {
    kind: "project",
    repoPath: label === "platform" ? ROOT : `/code/${label}`,
    label,
    path: ".verdikt/flows/",
    baseRefMissing: false,
    flows: [],
  };
}

it("offers no New task anywhere, neither on a row nor in its menu", async () => {
  renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  await vi.waitFor(() => {
    fireEvent.contextMenu(rowOf(platform, "/ship"));
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });
  expect(
    (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
  ).toEqual(["Open in editor"]);
  expect(screen.queryByText(/New task/u)).not.toBeInTheDocument();
});

it("opens a flow in the editor from the right click on its row", async () => {
  const user = userEvent.setup();
  renderAt("/flows");
  const platform = await screen.findByRole("region", { name: /^platform/u });

  await vi.waitFor(() => {
    fireEvent.contextMenu(rowOf(platform, "/ship"));
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });
  await user.click(
    await screen.findByRole("menuitem", { name: "Open in editor" }),
  );

  await vi.waitFor(() => {
    expect(host.open).toHaveBeenCalledWith({ id: SHIP_ID });
  });
});

it("offers only the editor in the … of a flow that is committed", async () => {
  const user = userEvent.setup();
  renderAt(detailOf(SHIP_ID));

  await user.click(await screen.findByRole("button", { name: "More actions" }));

  expect(
    (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
  ).toEqual(["Open in editor"]);
});

it("deletes a flow once it is confirmed, and goes back to the flows", async () => {
  const user = userEvent.setup();
  const files = [
    { path: "flows/ship.yaml", change: "new", digest: "d1" },
    { path: "scripts/ship.sh", change: "new", digest: "d2" },
  ] as const;
  host.get.mockResolvedValue({ ...SHIP, deletable: true });
  host.deletion.mockResolvedValue({ files: [...files] });
  const view = renderAt(detailOf(SHIP_ID));

  await user.click(await screen.findByRole("button", { name: "More actions" }));
  const item = await screen.findByRole("menuitem", {
    name: "Delete this flow…",
  });
  await vi.waitFor(() => {
    expect(item).not.toHaveAttribute("aria-disabled", "true");
  });
  await user.click(item);
  const dialog = await screen.findByRole("dialog", { name: "Delete /ship?" });
  expect(dialog).toHaveTextContent(
    "Its file and the scripts only it runs are deleted. The conversation that wrote it is archived. This can't be undone.",
  );
  expect(
    within(within(dialog).getByRole("region", { name: "Files Delete touches" }))
      .getAllByRole("listitem")
      .map((file) => file.textContent),
  ).toEqual(["flows/ship.yamldeleted", "scripts/ship.shdeleted"]);
  expect(host.remove).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: /^Delete/u }));

  await vi.waitFor(() => {
    expect(host.remove).toHaveBeenCalledWith({
      id: SHIP_ID,
      files: [...files],
    });
  });
  await vi.waitFor(() => {
    expect(view.pathname()).toBe("/flows");
  });
});

it("says a script stays when Delete touches the flow's file alone", async () => {
  const user = userEvent.setup();
  host.get.mockResolvedValue({ ...SHIP, deletable: true });
  host.deletion.mockResolvedValue({
    files: [{ path: "flows/ship.yaml", change: "new", digest: "d1" }],
  });
  renderAt(detailOf(SHIP_ID));

  await user.click(await screen.findByRole("button", { name: "More actions" }));
  const item = await screen.findByRole("menuitem", {
    name: "Delete this flow…",
  });
  await vi.waitFor(() => {
    expect(item).not.toHaveAttribute("aria-disabled", "true");
  });
  await user.click(item);

  expect(
    await screen.findByRole("dialog", { name: "Delete /ship?" }),
  ).toHaveTextContent("Only its file is deleted: a script it runs stays.");
});

it("lists a connected repository without a flow, with a link to write the first one there", async () => {
  const user = userEvent.setup();
  host.groups.mockResolvedValue({ groups: [groupOf("platform")] });
  const view = renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  await vi.waitFor(() => {
    expect(platform).toHaveTextContent("No flow yet. Write the first one");
  });
  await user.click(
    within(platform).getByRole("link", { name: "Write the first one" }),
  );

  await vi.waitFor(() => {
    expect(view.pathname()).toBe("/flows/new");
  });
  expect(view.search()).toEqual({ repo: PLATFORM.id });
});

it("says when the base ref of a repo is missing, and how to set it, in the group of that repository alone", async () => {
  host.groups.mockResolvedValue({
    groups: [
      { ...groupOf("billing"), flows: [SHIP_ENTRY] },
      { ...groupOf("platform"), baseRefMissing: true, flows: [SHIP_ENTRY] },
    ],
  });
  renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  expect(within(platform).getByRole("note")).toHaveTextContent(
    "The main branch of the remote was not found Verdikt shows the flows of your checkout instead. To set the main branch, run git remote set-head origin <branch> in this repository.",
  );
  expect(within(platform).getByRole("link", { name: /ship/u })).toBeVisible();
  expect(
    within(screen.getByRole("region", { name: /^billing/u })).queryByRole(
      "note",
    ),
  ).not.toBeInTheDocument();
});

it("offers to add a repository when nothing is there, and lists it once added", async () => {
  const user = userEvent.setup();
  host.groups.mockResolvedValue({ groups: [] });
  host.repos.mockResolvedValue({ repos: [] });
  host.addRepo.mockResolvedValue(PLATFORM);
  renderAt("/flows");

  expect(await screen.findByText("No repository connected")).toBeVisible();
  expect(
    screen.getByText("Flows live in a repository. Add one to get started."),
  ).toBeVisible();
  host.groups.mockResolvedValue(GROUPS);
  host.repos.mockResolvedValue({ repos: [PLATFORM] });
  await user.click(
    within(screen.getByRole("main")).getByRole("button", {
      name: "Add repository",
    }),
  );

  expect(
    await screen.findByRole("region", { name: /^platform/u }),
  ).toBeVisible();
});

it("starts a flow in a repository from its menu", async () => {
  const user = userEvent.setup();
  const view = renderAt("/flows");

  await user.click(
    await screen.findByRole("button", { name: "Actions of platform" }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "New flow here" }),
  );

  await vi.waitFor(() => {
    expect(view.pathname()).toBe("/flows/new");
  });
  expect(view.search()).toEqual({ repo: PLATFORM.id });
});

it("disconnects a repository from its menu, and leaves Add repository in the header", async () => {
  const user = userEvent.setup();
  renderAt("/flows");

  await user.click(
    await screen.findByRole("button", { name: "Actions of platform" }),
  );
  const personal = GROUPS.groups.filter(({ kind }) => kind === "personal");
  host.groups.mockResolvedValue({ groups: personal });
  host.repos.mockResolvedValue({ repos: [] });
  await user.click(
    await screen.findByRole("menuitem", { name: "Disconnect repository" }),
  );

  expect(host.disconnect).toHaveBeenCalledWith({ repoId: PLATFORM.id });
  await vi.waitFor(() => {
    expect(
      screen.queryByRole("region", { name: /^platform/u }),
    ).not.toBeInTheDocument();
  });
  expect(screen.getByRole("region", { name: /^Personal/u })).toBeVisible();
  expect(screen.getByRole("button", { name: "Add repository" })).toBeVisible();
});

it("shows an input with its label, its name, its choices and its description", async () => {
  const [goal] = INPUTS;
  if (goal === undefined) throw new Error("no input");
  host.get.mockResolvedValue({
    ...SHIP,
    inputs: [
      {
        ...goal,
        name: "size",
        label: "How big",
        types: ["choice"],
        options: ["small", "large"],
        description: "Large takes the whole module.",
        default: "small",
      },
    ],
  });
  renderAt(detailOf(SHIP_ID));

  const inputs = await screen.findByRole("list", { name: "Inputs" });
  expect(within(inputs).getByRole("listitem")).toHaveTextContent(
    "How bigsizeOne of small, largeLarge takes the whole module.Default small",
  );
});

it("folds a long description behind Show more", async () => {
  const user = userEvent.setup();
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(40);
  renderAt(detailOf(SHIP_ID));

  const description = await screen.findByText("Research then build.");
  expect(description).toHaveClass("line-clamp-2");
  const [more] = screen.getAllByRole("button", { name: "Show more" });
  if (more === undefined) throw new Error("no Show more");
  await user.click(more);

  expect(description).not.toHaveClass("line-clamp-2");
  expect(screen.getByRole("button", { name: "Show less" })).toBeVisible();
  vi.restoreAllMocks();
});

function shipWith(...changes: Partial<FlowDetail["steps"][number]>[]) {
  host.get.mockResolvedValue({
    ...SHIP,
    steps: SHIP.steps.map((step, index) => ({ ...step, ...changes[index] })),
  });
}

it("shows a tool step with its values, that it asks first, and a link to its tool", async () => {
  shipWith({
    id: "search",
    kind: "tool",
    skill: "videos/search",
    with: { query: "${{ inputs.topic }}", limit: "30" },
    confirm: true,
  });
  renderAt(detailOf(SHIP_ID));

  const [card] = within(
    await screen.findByRole("list", { name: "Steps" }),
  ).getAllByRole("listitem");
  if (card === undefined) throw new Error("No step");
  expect(
    await within(card).findByRole("link", { name: "videos/search" }),
  ).toHaveAttribute(
    "href",
    `/flows/tools/videos/search?repo=${toolRepoId("platform")}`,
  );
  expect(card).toHaveTextContent(
    "1searchvideos/searchAsks firstToolquery${{ inputs.topic }}limit30",
  );
  expect(
    within(card).queryByRole("button", { name: /^Test/u }),
  ).not.toBeInTheDocument();
});

it("shows the arguments of a tool that declares no input", async () => {
  shipWith({
    id: "search",
    kind: "tool",
    skill: "videos/search",
    arguments: ["--limit", "10"],
  });
  renderAt(detailOf(SHIP_ID));

  expect(await screen.findByLabelText("Values")).toHaveTextContent(
    "arguments--limit 10",
  );
});

it("names what a skill step can use: a folder with its count, a tool, and one that does not exist", async () => {
  shipWith({
    tools: ["stats", "videos/details", "videos/gone"],
    problem: "Step 1 names videos/gone, which is not a tool.",
  });
  renderAt(detailOf(SHIP_ID));

  expect(
    await screen.findByRole("link", { name: /^stats\/ ?2 tools$/u }),
  ).toHaveAttribute("href", "/flows/tools");
  expect(screen.getByRole("link", { name: "videos/details" })).toHaveAttribute(
    "href",
    `/flows/tools/videos/details?repo=${toolRepoId("platform")}`,
  );
  const steps = screen.getByRole("list", { name: "Steps" });
  expect(steps).toHaveTextContent("videos/gone does not exist");
});

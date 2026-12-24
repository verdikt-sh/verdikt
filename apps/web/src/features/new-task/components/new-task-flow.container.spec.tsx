import type {
  ClaudeModels,
  FlowDetail,
  FlowSummary,
  Preferences,
  Repo,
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
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewTaskContainer } from "~/features/new-task/new-task.container";
import {
  claudeModelsQuery,
  flowListQuery,
  flowQuery,
  preferencesQuery,
  repoListQuery,
  skillListQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { NO_FLOW, validateNewTaskSearch } from "~/lib/new-task-search";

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
    claudeCode: { find: () => host.pending(), models: () => host.pending() },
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
};
const WIDGET = {
  id: "0190a4c0-0000-7000-8000-0000000000bb",
  name: "widget",
  firstName: "ada",
  root: "/code/widget",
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
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "claude",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  currentOrganisation: null,
};
const MODELS: ClaudeModels = {
  source: "claude-code",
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
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
};
const SHIP: FlowDetail = {
  ...SHIP_SUMMARY,
  source: null,
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  defaults: { model: null, effort: null, permissions: null },
  problemDetail: null,
  localChanges: null,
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
      variantStep: false,
      listInput: null,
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
      variantStep: false,
      listInput: null,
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
    secrets: [],
    signIns: [],
    questions: [],
  });
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function openNewTask({
  flows = [SHIP_SUMMARY],
  lastRepo = null,
  repos = [PLATFORM, WIDGET],
  at = "/new-task",
  detail = SHIP,
  localDetail = detail,
  loading = false,
}: {
  loading?: boolean;
  flows?: FlowSummary[];
  lastRepo?: string | null;
  repos?: Repo[];
  at?: string;
  detail?: FlowDetail;
  localDetail?: FlowDetail;
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(repoListQuery().queryKey, { repos });
  queryClient.setQueryData(preferencesQuery().queryKey, {
    ...PREFERENCES,
    lastRepo,
  });
  queryClient.setQueryData(skillListQuery(PLATFORM.id).queryKey, {
    skills: [],
  });
  queryClient.setQueryData(claudeModelsQuery().queryKey, MODELS);
  if (!loading) {
    queryClient.setQueryData(flowListQuery(PLATFORM.id).queryKey, { flows });
  }
  queryClient.setQueryData(flowListQuery(WIDGET.id).queryKey, { flows: [] });
  queryClient.setQueryData(flowQuery(SHIP_ID).queryKey, detail);
  queryClient.setQueryData(flowQuery(SHIP_ID, "local").queryKey, localDetail);
  queryClient.setQueryData(flowQuery(MY_SHIP_ID).queryKey, MY_SHIP);
  queryClient.setQueryData(taskListQuery().queryKey, { tasks: [] });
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
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { search: () => router.state.location.search };
}

it("asks for a flow first when the repository offers some, grouped by where they live, No flow picked", async () => {
  openNewTask();

  const list = await screen.findByRole("listbox");
  expect(
    within(list).getByRole("option", { name: /^No flow/u }),
  ).toHaveAttribute("aria-selected", "true");
  expect(
    within(list).getByRole("group", { name: "This repository · platform" }),
  ).toHaveTextContent("/ship");
  expect(
    screen.getByRole("link", { name: /^Continue without a flow/u }),
  ).toBeVisible();
  expect(
    screen.queryByRole("textbox", { name: "Prompt" }),
  ).not.toBeInTheDocument();
});

it("opens the prompt with a No flow chip once No flow is chosen, and comes back to the choice with Change", async () => {
  const view = openNewTask();

  fireEvent.click(
    await screen.findByRole("link", { name: /^Continue without a flow/u }),
  );

  expect(
    await screen.findByRole("textbox", { name: "Prompt" }),
  ).toBeInTheDocument();
  expect(view.search()).toMatchObject({ flow: "none" });

  fireEvent.click(screen.getByRole("link", { name: "Change" }));

  expect(await screen.findByRole("listbox")).toBeInTheDocument();
  expect(view.search()).toMatchObject({ flow: "" });
});

it("opens the prompt at once, with no chip, when the repository offers no flow", async () => {
  openNewTask({ flows: [] });

  expect(
    await screen.findByRole("textbox", { name: "Prompt" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Change" }),
  ).not.toBeInTheDocument();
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
  const runFrom = within(form).getByRole("group", { name: "Run from" });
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

it("keeps Launch disabled while a required input is empty, says what it misses only once ⌘↵ tried, then launches the flow with its inputs by name", async () => {
  openNewTask({ at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}` });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });
  expect(form).toHaveTextContent(
    "platform · The flow lives in this repository, so it runs there.",
  );
  expect(screen.queryByText("/ship needs its Goal.")).not.toBeInTheDocument();
  expect(within(form).getByRole("button", { name: /^Launch/u })).toBeDisabled();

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
    secrets: [],
    signIns: [],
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

it("launches again once the start question was canceled, and never behind it", async () => {
  host.prepare.mockResolvedValue({
    flow: "ship",
    refused: null,
    missing: ["jq"],
    secrets: [],
    signIns: [],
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

it("says the bounds of a number under its field while it is typed, and keeps Launch disabled", async () => {
  const form = await openShip(
    withInput({ label: "Rounds", types: ["number"], max: 5 }),
  );

  fireEvent.change(screen.getByLabelText(/^Rounds/u), {
    target: { value: "6" },
  });

  expect(screen.getByLabelText(/^Rounds/u)).toHaveAccessibleDescription(
    "5 at most.",
  );
  expect(within(form).getByRole("button", { name: /^Launch/u })).toBeDisabled();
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

it("says beside Launch why a flow cannot start", async () => {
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
  expect(form).toHaveTextContent(
    "platform · The flow lives in this repository, so it runs there.",
  );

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

  expect(form).toHaveTextContent(
    "platform · The flow lives in this repository",
  );
  expect(screen.getByText("Your personal /ship replaces it.")).toBeVisible();
  expect(form).not.toHaveTextContent("so it runs there");
  expect(form).not.toHaveTextContent("is not in platform");
  expect(
    screen.queryByRole("button", { name: /^Repository/u }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/^Goal/u), {
    target: { value: "Fix the login" },
  });
  expect(within(form).getByRole("button", { name: /^Launch/u })).toBeDisabled();
});

it("names the repository of a project flow while its flows load, without a menu", async () => {
  openNewTask({
    loading: true,
    at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
  });
  const form = await screen.findByRole("form", { name: "Inputs of /ship" });

  expect(form).toHaveTextContent(
    "platform · The flow lives in this repository, so it runs there.",
  );
  expect(
    screen.queryByRole("button", { name: /^Repository/u }),
  ).not.toBeInTheDocument();
});

async function backToAllFlows(): Promise<void> {
  fireEvent.click(await screen.findByRole("link", { name: "All flows" }));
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

  fireEvent.click(screen.getByRole("link", { name: "Change" }));

  expect(await screen.findByText("This repository · platform")).toBeVisible();
});

it.each([
  [
    "its link",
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
      flows: [MY_SHIP_SUMMARY],
      lastRepo: WIDGET.id,
      at: `/new-task?flow=${encodeURIComponent(SHIP_ID)}`,
    });
    await backToAllFlows();
    fireEvent.click(screen.getByRole("option", { name: /^\/ship/u }));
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
  expect(screen.getByText("This repository · platform")).toBeVisible();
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

it("keeps the prompt, with a No flow chip, when a repository with flows is chosen in it", async () => {
  const view = openNewTask({ lastRepo: WIDGET.id });
  const prompt = await screen.findByRole("textbox", { name: "Prompt" });
  fireEvent.change(prompt, { target: { value: "Dark mode" } });
  await vi.waitFor(() => {
    expect(view.search()).toMatchObject({ flow: "none" });
  });

  fireEvent.pointerDown(
    screen.getByRole("button", { name: "Repository: widget" }),
    { button: 0, ctrlKey: false },
  );
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: "platform" }),
  );

  expect(
    await screen.findByRole("link", { name: "Change" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Prompt" })).toHaveTextContent(
    "Dark mode",
  );
});

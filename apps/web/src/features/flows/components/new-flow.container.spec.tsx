import type {
  ClaudeModels,
  FlowDetail,
  FlowFileCreated,
  FlowGroups,
  DiscardFlowFilesInput,
  LocalDiscarded,
  NewFlow,
  NewFlowRead,
  OpenInList,
  Preferences,
  RepoList,
  TaskList,
} from "@repo/sdk";
import type { NewFlowInput, NewFlowTask } from "@repo/sdk/task";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewFlowWritingContainer } from "~/features/flows/new-flow-writing.container";
import { NewFlowContainer } from "~/features/flows/new-flow.container";

const host = vi.hoisted(() => ({
  newFlowTask: vi.fn<(input: NewFlowInput) => Promise<NewFlowTask>>(),
  createFile:
    vi.fn<
      (input: {
        repoId: string;
        level: string;
        name: string;
      }) => Promise<FlowFileCreated>
    >(),
  newFlow: vi.fn<(input: { id: string }) => Promise<NewFlowRead>>(),
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail | null>>(),
  discardNew:
    vi.fn<(input: DiscardFlowFilesInput) => Promise<LocalDiscarded>>(),
  tasks: vi.fn<() => Promise<TaskList>>(),
  groups: vi.fn<() => Promise<FlowGroups>>(),
  repos: vi.fn<() => Promise<RepoList>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      list: () => Promise.resolve({ flows: [] }),
      groups: () => host.groups(),
      createFile: (input) => host.createFile(input),
      newFlow: (input) => host.newFlow(input),
      get: (input) => host.get(input),
      discardNew: (input) => host.discardNew(input),
    },
    task: {
      newFlow: (input) => host.newFlowTask(input),
      list: () => host.tasks(),
    },
    repo: { list: () => host.repos() },
    preference: { get: () => Promise.resolve(PREFERENCES) },
    claudeCode: { models: () => Promise.resolve(MODELS) },
    openIn: { list: () => Promise.resolve(OPEN_IN) },
  });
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

const OPEN_IN: OpenInList = {
  items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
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
  source: "aliases",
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

const FLOW_ID = "project:/code/platform:release-notes";
const TASK_ID = "0190a4c0-0000-7000-8000-0000000000c1";
const SESSION_ID = "0190a4c0-0000-7000-8000-0000000000c2";

const NEW_FLOW: NewFlow = {
  id: FLOW_ID,
  name: "release-notes",
  path: ".verdikt/flows/release-notes.yaml",
  request: "Draft release notes from the merged PRs.",
  taskId: TASK_ID,
  sessionId: SESSION_ID,
  files: [
    {
      path: ".verdikt/flows/release-notes.yaml",
      change: "new",
      digest: "d1",
    },
  ],
};

const RELEASE_NOTES: FlowDetail = {
  id: FLOW_ID,
  token: "/release-notes",
  name: "release-notes",
  description: null,
  level: "project",
  repoPath: "/code/platform",
  stepCount: 2,
  launchable: true,
  problem: null,
  local: { only: true, outdated: false, files: 1, branch: "feat/ship" },
  deletedLocally: false,
  source: null,
  label: "platform",
  path: ".verdikt/flows/release-notes.yaml",
  defaults: { model: null, effort: null, permissions: "default" },
  problemDetail: null,
  localChanges: null,
  inputs: [],
  steps: [
    {
      id: "collect",
      kind: "skill",
      next: [{ answer: null, to: "draft" }],
      skill: "collect",
      args: null,
      description: null,
      transition: "goes-on",
      model: null,
      effort: null,
      problem: null,
      place: {
        line: 2,
        column: null,
        excerpt: [
          { number: 1, text: "steps:", mark: null },
          { number: 2, text: "  - skill: collect", mark: null },
        ],
      },
      variantStep: false,
      listInput: null,
    },
    {
      id: "draft",
      kind: "skill",
      next: [{ answer: null, to: null }],
      skill: "draft",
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

function tasksWith(status: "working" | "idle"): TaskList {
  return {
    tasks: [
      {
        id: TASK_ID,
        title: "New flow /release-notes",
        orgId: null,
        pinned: false,
        pickedUp: null,
        sessions: [
          {
            id: SESSION_ID,
            title: "New flow",
            status,
            markedUnread: false,
            state: "on",
            lastActiveAt: "2026-12-19T09:00:00.000Z",
            conversationMissing: false,
          },
        ],
        repoName: "platform",
        branch: "main",
        worktree: {
          kind: "worktree",
          status: "ready",
          path: "/code/platform",
          failure: null,
        },
        state: "on",
      },
    ],
  };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
  for (const call of Object.values(host)) call.mockReset();
  host.newFlow.mockResolvedValue(NEW_FLOW);
  host.groups.mockResolvedValue({ groups: [] });
  host.repos.mockResolvedValue({ repos: [PLATFORM] });
  host.get.mockResolvedValue(RELEASE_NOTES);
  host.tasks.mockResolvedValue(tasksWith("idle"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const WRITING_AT = `/flows/new/${encodeURIComponent(FLOW_ID)}`;

function renderAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="title" />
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
          component: () => <p>Flows list</p>,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/new/",
          component: NewFlowContainer,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/new/$flowId",
          component: NewFlowWritingContainer,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/$flowId",
          component: () => null,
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
  return { pathname: () => router.state.location.pathname };
}

it("asks Claude for the flow with its name, place and request, then opens its New-flow screen", async () => {
  const user = userEvent.setup();
  host.newFlowTask.mockImplementation((input) => {
    const [task] = tasksWith("working").tasks;
    if (task === undefined) throw new Error("no task");
    return Promise.resolve({
      ...task,
      id: input.id,
      flowStep: {
        kind: "session",
        taskId: input.id,
        sessionId: input.session.id,
      },
      flowId: FLOW_ID,
    });
  });
  const view = renderAt("/flows/new");

  const ask = await screen.findByRole("button", { name: "Ask Claude" });
  expect(ask).toBeDisabled();
  await user.type(
    screen.getByRole("textbox", { name: "Name" }),
    "release-notes",
  );
  await user.click(screen.getByRole("button", { name: /^Personal/u }));
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Draft release notes.",
  );
  await user.click(ask);

  await vi.waitFor(() => {
    expect(view.pathname()).toBe(WRITING_AT);
  });
  expect(host.newFlowTask).toHaveBeenCalledWith(
    expect.objectContaining({
      repoId: PLATFORM.id,
      level: "personal",
      name: "release-notes",
      from: null,
      request: "Draft release notes.",
    }),
  );
});

const PLATFORM_FLOWS: FlowGroups = {
  groups: [
    {
      kind: "project",
      repoPath: "/code/platform",
      label: "platform",
      path: ".verdikt/flows",
      flows: [
        {
          id: "project:/code/platform:ship",
          token: "/ship",
          name: "ship",
          description: null,
          level: "project",
          repoPath: "/code/platform",
          stepCount: 1,
          inputCount: 0,
          chain: [{ label: "review", path: null }],
          extension: ".yaml",
          launchable: true,
          problem: null,
          local: null,
          deletedLocally: false,
        },
      ],
    },
  ],
};

it("says as it is typed that a name is refused or taken, and asks nothing with it", async () => {
  const user = userEvent.setup();
  host.groups.mockResolvedValue(PLATFORM_FLOWS);
  renderAt("/flows/new");
  const ask = await screen.findByRole("button", { name: "Ask Claude" });
  const empty = await screen.findByRole("button", {
    name: "Open an empty file in Zed",
  });
  const name = screen.getByRole("textbox", { name: "Name" });
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Ship it.",
  );

  await user.type(name, "ship");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "A flow already has this name here. Pick another name, or save it elsewhere.",
  );
  expect(name).toBeInvalid();
  expect(name).toHaveAccessibleDescription(/already has this name/u);
  expect(ask).toBeDisabled();
  expect(empty).toBeDisabled();

  await user.type(name, " it");
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Use letters, digits, dots, dashes and underscores, starting with a letter or a digit.",
  );
  expect(ask).toBeDisabled();

  await user.clear(name);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  await user.type(name, "ship-it");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(ask).toBeEnabled();
  expect(empty).toBeEnabled();
});

it("frees a name taken in the repository once the flow is saved in Personal, and says where Claude writes it", async () => {
  const user = userEvent.setup();
  host.groups.mockResolvedValue(PLATFORM_FLOWS);
  renderAt("/flows/new");
  await user.type(await screen.findByRole("textbox", { name: "Name" }), "ship");
  await screen.findByRole("alert");
  expect(
    screen.getByText(/in your checkout of platform, on the branch it is on/u),
  ).toBeVisible();

  await user.click(screen.getByRole("button", { name: /^Personal/u }));

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(
    screen.getByText(
      "Claude writes the flow and its scripts in ~/.verdikt/flows/, for all your repositories, from a session in your checkout of platform. Then Verdikt checks the file. Nothing is pushed.",
    ),
  ).toBeVisible();
});

it("lets the user choose the repository Claude works from", async () => {
  const user = userEvent.setup();
  host.repos.mockResolvedValue({ repos: [PLATFORM, WIDGET] });
  host.newFlowTask.mockReturnValue(new Promise(() => undefined));
  renderAt("/flows/new");
  await user.type(
    await screen.findByRole("textbox", { name: "Name" }),
    "notes",
  );
  await user.click(screen.getByRole("button", { name: /^Personal/u }));
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Draft release notes.",
  );

  await user.click(screen.getByRole("combobox", { name: "Repository" }));
  await user.click(await screen.findByRole("option", { name: "widget" }));
  await user.click(screen.getByRole("button", { name: "Ask Claude" }));

  await vi.waitFor(() => {
    expect(host.newFlowTask).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: WIDGET.id, level: "personal" }),
    );
  });
});

it("asks Claude once when the button is clicked twice at once", async () => {
  const user = userEvent.setup();
  host.newFlowTask.mockReturnValue(new Promise(() => undefined));
  renderAt("/flows/new");
  const ask = await screen.findByRole("button", { name: "Ask Claude" });
  await user.type(screen.getByRole("textbox", { name: "Name" }), "notes");
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Draft release notes.",
  );
  await vi.waitFor(() => {
    expect(ask).toBeEnabled();
  });

  act(() => {
    ask.click();
    ask.click();
  });

  await vi.waitFor(() => {
    expect(host.newFlowTask).toHaveBeenCalled();
  });
  expect(host.newFlowTask).toHaveBeenCalledTimes(1);
  expect(ask).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Open an empty file in Zed" }),
  ).toBeDisabled();
});

it("lets the user ask again once Claude could not be asked", async () => {
  const user = userEvent.setup();
  host.newFlowTask.mockRejectedValue(new Error("refused"));
  renderAt("/flows/new");
  const ask = await screen.findByRole("button", { name: "Ask Claude" });
  await user.type(screen.getByRole("textbox", { name: "Name" }), "notes");
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Draft release notes.",
  );
  await user.click(ask);
  await vi.waitFor(() => {
    expect(host.newFlowTask).toHaveBeenCalledTimes(1);
  });
  await vi.waitFor(() => {
    expect(ask).toBeEnabled();
  });

  await user.click(ask);

  await vi.waitFor(() => {
    expect(host.newFlowTask).toHaveBeenCalledTimes(2);
  });
});

it("creates one empty file when the button is clicked twice at once", async () => {
  const user = userEvent.setup();
  host.createFile.mockReturnValue(new Promise(() => undefined));
  renderAt("/flows/new");
  const open = await screen.findByRole("button", {
    name: "Open an empty file in Zed",
  });
  await user.type(screen.getByRole("textbox", { name: "Name" }), "notes");

  act(() => {
    open.click();
    open.click();
  });

  await vi.waitFor(() => {
    expect(host.createFile).toHaveBeenCalled();
  });
  expect(host.createFile).toHaveBeenCalledTimes(1);
});

it("opens an empty file in the editor without asking Claude", async () => {
  const user = userEvent.setup();
  host.createFile.mockResolvedValue({
    id: FLOW_ID,
    opened: { name: "Zed", shown: ".verdikt/flows/release-notes.yaml" },
  });
  const view = renderAt("/flows/new");

  const open = await screen.findByRole("button", {
    name: "Open an empty file in Zed",
  });
  expect(open).toBeDisabled();
  await user.type(
    screen.getByRole("textbox", { name: "Name" }),
    "release-notes",
  );
  await user.click(open);

  await vi.waitFor(() => {
    expect(view.pathname()).toBe(WRITING_AT);
  });
  expect(host.createFile).toHaveBeenCalledWith({
    repoId: PLATFORM.id,
    level: "project",
    name: "release-notes",
  });
  expect(host.newFlowTask).not.toHaveBeenCalled();
});

it("shows Claude writing, with the step it is on marked in the graph", async () => {
  host.tasks.mockResolvedValue(tasksWith("working"));
  renderAt(WRITING_AT);

  expect(
    await screen.findByText("Claude is writing the flow"),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: /draft/u, current: "step" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Discard" }),
  ).not.toBeInTheDocument();
});

it("shows the check once written, and a step's lines in the file when it is picked", async () => {
  const user = userEvent.setup();
  renderAt(WRITING_AT);

  expect(await screen.findByText("Flow check passed")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "/release-notes" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Open the flow" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: /collect/u }));

  const panel = screen.getByRole("region", { name: "Step /collect" });
  expect(
    within(panel).getByRole("list", { name: "Lines of the step" }),
  ).toHaveTextContent(/steps:\s*2\s*- skill: collect/u);
});

it("says the check failed at its line", async () => {
  host.get.mockResolvedValue({
    ...RELEASE_NOTES,
    problemDetail: {
      reason: "A step needs a skill.",
      files: [".verdikt/flows/release-notes.yaml"],
      place: { line: 4, column: null, excerpt: [] },
    },
  });
  renderAt(WRITING_AT);

  expect(await screen.findByText("Flow check failed")).toBeInTheDocument();
  expect(
    screen.getAllByText(".verdikt/flows/release-notes.yaml · line 4")[0],
  ).toBeVisible();
});

it("discards the new flow once confirmed, then goes back to the flows", async () => {
  const user = userEvent.setup();
  host.discardNew.mockResolvedValue({ restored: 0, deleted: 1, kept: 0 });
  const view = renderAt(WRITING_AT);

  await user.click(await screen.findByRole("button", { name: "Discard" }));
  expect(
    await screen.findByText("Discard /release-notes?"),
  ).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Only its file: a script it runs stays",
  );
  expect(host.discardNew).not.toHaveBeenCalled();
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: /^Discard/u,
    }),
  );

  await vi.waitFor(() => {
    expect(view.pathname()).toBe("/flows");
  });
  expect(host.discardNew).toHaveBeenCalledWith({
    id: FLOW_ID,
    files: NEW_FLOW.files,
  });
});

it("says the scripts only it runs go with a new flow, when they are listed", async () => {
  host.newFlow.mockResolvedValue({
    ...NEW_FLOW,
    files: [
      ...NEW_FLOW.files,
      { path: "scripts/notes.sh", change: "new", digest: "d2" },
    ],
  });
  renderAt(WRITING_AT);

  await userEvent.click(await screen.findByRole("button", { name: "Discard" }));

  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Its file and the scripts only it runs.",
  );
});

it("says a flow is no longer new once launched", async () => {
  host.newFlow.mockResolvedValue(null);
  renderAt(WRITING_AT);

  expect(
    await screen.findByText(
      "This flow is no longer new: it was launched or discarded.",
    ),
  ).toBeInTheDocument();
});

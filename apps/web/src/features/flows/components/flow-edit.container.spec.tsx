import type {
  ChangedStep,
  AgentModels,
  FlowChanges,
  FlowChangesInput,
  FlowChangesRead,
  FlowComparison,
  FlowDetail,
  FlowProblemDetail,
  OpenInList,
  Preferences,
  TaskList,
} from "@repo/sdk";
import type {
  ChangeFlowInput,
  FlowConversation,
  FlowConversationTask,
} from "@repo/sdk/task";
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
import { FlowDetailContainer } from "~/features/flows/flow-detail.container";
import { FlowEditContainer } from "~/features/flows/flow-edit.container";
import { flowQuery, taskListQuery } from "~/lib/host-queries";
import { takeWake } from "~/lib/session-wake";

const host = vi.hoisted(() => ({
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail | null>>(),
  changes: vi.fn<(input: FlowChangesInput) => Promise<FlowChangesRead>>(),
  changeFlow:
    vi.fn<(input: ChangeFlowInput) => Promise<FlowConversationTask>>(),
  tasks: vi.fn<() => Promise<TaskList>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      get: (input) => host.get(input),
      changes: (input) => host.changes(input),
    },
    task: {
      changeFlow: (input) => host.changeFlow(input),
      list: () => host.tasks(),
    },
    preference: { get: () => Promise.resolve(PREFERENCES) },
    agentProvider: { models: () => Promise.resolve(MODELS) },
    openIn: { list: () => Promise.resolve(OPEN_IN) },
  });
});

const FLOW_OF_PERSONAL = "personal::ship";

const BROKEN: FlowProblemDetail = {
  files: [".verdikt/flows/ship.yaml"],
  reason: "Unknown key `skil`.",
  place: {
    line: 4,
    column: null,
    excerpt: [{ number: 4, text: "  - skil: plan", mark: null }],
  },
};

const OPEN_IN: OpenInList = {
  items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
  detected: true,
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
  notificationSound: true,
  keepAwake: false,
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

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000c1";
const SESSION_ID = "0190a4c0-0000-7000-8000-0000000000c2";

const NO_LINES = { added: 0, removed: 0, lines: [] };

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
  local: { files: 1, only: false, outdated: false, branch: "feat/ship" },
  deletedLocally: false,
  labels: [],
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5f60718" },
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  modelsAsked: [],
  defaults: { model: null, effort: null, permissions: null, trustTools: false },
  agents: ["claude"],
  problemDetail: null,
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
            {
              change: "removed",
              before: 1,
              after: null,
              text: "  - implement",
            },
            { change: "added", before: null, after: 1, text: "  - plan" },
          ],
        },
      },
    ],
    stepCount: 2,
    problem: null,
    problemDetail: null,
  },
  inputs: [],
  steps: [],
};

function stepOf({
  id,
  change,
  ...rest
}: Pick<ChangedStep, "id" | "change"> & Partial<ChangedStep>): ChangedStep {
  return {
    id,
    kind: "skill",
    next: [{ answer: null, to: null, change: "same" }],
    skill: id,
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
    change,
    linkChanged: false,
    diff: NO_LINES,
    ...rest,
  };
}

const LAST: FlowComparison = {
  trustTools: null,
  steps: [
    stepOf({
      id: "research",
      change: "same",
      linkChanged: true,
      next: [
        { answer: null, to: "implement", change: "removed" },
        { answer: null, to: "plan", change: "added" },
      ],
    }),
    stepOf({
      id: "plan",
      change: "added",
      description: "Write the plan.",
      next: [{ answer: null, to: null, change: "added" }],
      diff: {
        added: 2,
        removed: 0,
        lines: [
          { change: "added", before: null, after: 4, text: "  - id: plan" },
          { change: "added", before: null, after: 5, text: "    skill: plan" },
        ],
      },
    }),
    stepOf({
      id: "implement",
      change: "removed",
      next: [{ answer: null, to: null, change: "removed" }],
    }),
  ],
  count: { added: 1, changed: 0, removed: 1, linksChanged: 1 },
};

const BASE: FlowComparison = {
  trustTools: null,
  steps: [
    stepOf({ id: "research", change: "same" }),
    stepOf({ id: "review", change: "changed" }),
  ],
  count: { added: 0, changed: 1, removed: 0, linksChanged: 0 },
};

function conversationOf(
  over: Partial<FlowConversation> = {},
): FlowConversation {
  return {
    task: {
      id: TASK_ID,
      title: "Add a plan step",
      orgId: null,
      pinned: false,
      pickedUp: null,
      sessions: [
        {
          id: SESSION_ID,
          title: "Add a plan step",
          status: "idle",
          markedUnread: false,
          state: "on",
          lastActiveAt: "2026-12-19T09:00:00.000Z",
          conversationMissing: false,
          agent: "claude",
        },
      ],
      repoName: "platform",
      branch: "main",
      worktree: {
        kind: "worktree",
        status: "ready",
        path: ROOT,
        failure: null,
      },
      state: "on",
    },
    sessionId: SESSION_ID,
    flowId: SHIP_ID,
    flowName: "ship",
    level: "project",
    path: ".verdikt/flows/ship.yaml",
    request: "Add a plan step",
    purpose: "change",
    written: true,
    startedAt: "2026-12-19T09:00:00.000Z",
    ...over,
  };
}

function working(conversation: FlowConversation): FlowConversation {
  const { task } = conversation;
  return {
    ...conversation,
    task: {
      ...task,
      sessions: task.sessions.map((session) => ({
        ...session,
        status: "working",
      })),
    },
  };
}

const CHANGES: FlowChanges = {
  baseRef: "origin/main",
  base: BASE,
  sinceRequest: null,
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.get.mockReset();
  host.get.mockResolvedValue(SHIP);
  host.changes.mockReset();
  host.changes.mockResolvedValue(CHANGES);
  host.changeFlow.mockReset();
  host.tasks.mockReset();
  host.tasks.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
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
  const editRoute = createRoute({
    getParentRoute: () => appRoute,
    path: "/flows/$flowId/edit",
    component: () => <FlowEditContainer conversation={<p>Conversation</p>} />,
  }).update({ id: "/flows/$flowId_/edit" } as never);
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/",
          component: () => null,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/$flowId",
          component: FlowDetailContainer,
        }),
        editRoute,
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
    show: (flow: FlowDetail) => {
      queryClient.setQueryData(flowQuery(flow.id).queryKey, flow);
    },
    list: (list: TaskList) => {
      queryClient.setQueryData(taskListQuery().queryKey, list);
    },
  };
}

function detailOf(id: string): string {
  return `/flows/${encodeURIComponent(id)}`;
}

function editOf(id: string): string {
  return `${detailOf(id)}/edit`;
}

function nodeOf(step: string): HTMLElement {
  const node = screen
    .getAllByRole("button")
    .find((button) => button.getAttribute("data-step") === step);
  if (node === undefined) {
    throw new Error(`No node for ${step}`);
  }
  return node;
}

function conversationAt(id: string): string {
  return `${editOf(id)}?conversation=${TASK_ID}`;
}

it("opens Edit with Claude from the page of a flow", async () => {
  const view = renderAt(detailOf(SHIP_ID));

  await userEvent.click(
    await screen.findByRole("link", { name: "Edit with Claude" }),
  );

  await vi.waitFor(() => {
    expect(view.pathname()).toBe(editOf(SHIP_ID));
  });
  expect(
    await screen.findByRole("main", { name: "Edit with Claude" }),
  ).toHaveTextContent("What should change in /ship?");
});

it("offers Edit with Claude for a Personal flow", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    id: FLOW_OF_PERSONAL,
    level: "personal",
  });
  renderAt(detailOf(FLOW_OF_PERSONAL));
  expect(
    await screen.findByRole("link", { name: "Edit with Claude" }),
  ).toBeVisible();
});

it("asks only what should change while there is no conversation", async () => {
  renderAt(editOf(SHIP_ID));

  const field = await screen.findByRole("textbox", {
    name: "What should change in /ship?",
  });
  expect(field).toHaveFocus();
  expect(field).toHaveAttribute(
    "placeholder",
    "E.g. after review, add a judge step that scores the diff.",
  );
  expect(
    screen.getByText("Edits the files in your checkout. Nothing is pushed."),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Archive" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "New conversation" }),
  ).not.toBeInTheDocument();
});

it("opens the last conversation of the flow again", async () => {
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [
      conversationOf({
        flowId: FLOW_OF_PERSONAL,
        task: { ...conversationOf().task, id: SESSION_ID },
      }),
      conversationOf(),
    ],
  });
  const view = renderAt(editOf(SHIP_ID));

  expect(await screen.findByText("Conversation")).toBeVisible();
  expect(view.search()).toEqual({ conversation: TASK_ID });
  expect(takeWake(SESSION_ID)).toBe(true);
});

it("keeps what is typed when a conversation of the flow comes back meanwhile", async () => {
  const view = renderAt(editOf(SHIP_ID));
  const field = await screen.findByRole("textbox", {
    name: "What should change in /ship?",
  });
  await userEvent.type(field, "Add a judge");

  act(() => {
    view.list({
      tasks: [],
      toolConversations: [],
      automationRuns: [],
      flowConversations: [conversationOf()],
    });
  });

  expect(await screen.findByRole("textbox")).toHaveValue("Add a judge");
  expect(view.search()).toEqual({});
});

it("asks for another change from New conversation, beside the last one", async () => {
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [conversationOf()],
  });
  renderAt(conversationAt(SHIP_ID));

  await userEvent.click(
    await screen.findByRole("link", { name: "New conversation" }),
  );

  expect(
    await screen.findByRole("textbox", {
      name: "What should change in /ship?",
    }),
  ).toHaveFocus();
  expect(screen.queryByText("Conversation")).not.toBeInTheDocument();
});

it("goes back to the flow on Escape, unless something is typed", async () => {
  const view = renderAt(editOf(SHIP_ID));
  const field = await screen.findByRole("textbox");

  await userEvent.type(field, "Add");
  await userEvent.keyboard("{Escape}");
  expect(view.pathname()).toBe(editOf(SHIP_ID));

  await userEvent.clear(field);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => {
    expect(view.pathname()).toBe(detailOf(SHIP_ID));
  });
});

it("says where a Personal flow is edited", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    id: FLOW_OF_PERSONAL,
    level: "personal",
  });
  renderAt(editOf(FLOW_OF_PERSONAL));

  expect(
    await screen.findByText("Edits the files in ~/.verdikt/."),
  ).toBeVisible();
});

it("asks Claude with the shortcut, and stays on the page with the conversation", async () => {
  host.changeFlow.mockResolvedValue({
    ...conversationOf().task,
    flowStep: { kind: "session", sessionId: SESSION_ID },
    flowId: SHIP_ID,
  });
  const view = renderAt(editOf(SHIP_ID));
  const field = await screen.findByRole("textbox");
  const ask = screen.getByRole("button", { name: /^Ask Claude/u });
  expect(ask).toBeDisabled();
  await userEvent.type(field, "Add a judge step after review");
  await vi.waitFor(() => {
    expect(ask).toBeEnabled();
  });

  await userEvent.keyboard("{Meta>}{Enter}{/Meta}");

  await vi.waitFor(() => {
    expect(host.changeFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        flowId: SHIP_ID,
        request: "Add a judge step after review",
        session: expect.objectContaining({ model: "opus", effort: "high" }),
      }),
    );
  });
  const [input] = host.changeFlow.mock.calls[0] ?? [];
  await vi.waitFor(() => {
    expect(view.search()).toEqual({ conversation: input?.id });
  });
  expect(view.pathname()).toBe(editOf(SHIP_ID));
  expect(await screen.findByText("Conversation")).toBeVisible();
});

it("asks for one change when the button is clicked twice at once", async () => {
  host.changeFlow.mockReturnValue(new Promise(() => undefined));
  renderAt(editOf(SHIP_ID));
  const ask = await screen.findByRole("button", { name: /^Ask Claude/u });
  await userEvent.type(screen.getByRole("textbox"), "Add a judge step");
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

it("shows what the conversation changed, each step marked, the rest dimmed", async () => {
  host.changes.mockImplementation(({ taskId }) =>
    Promise.resolve({
      ...CHANGES,
      sinceRequest: taskId === TASK_ID ? LAST : null,
    }),
  );
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [conversationOf()],
  });
  renderAt(conversationAt(SHIP_ID));

  await vi.waitFor(() => {
    expect(screen.getByLabelText("What changed")).toHaveTextContent(
      "1 step added · 1 removed · 1 link changed",
    );
  });
  expect(nodeOf("plan")).toHaveTextContent("added");
  expect(nodeOf("implement")).toHaveTextContent("removed");
  expect(nodeOf("research")).toHaveTextContent("link changed");
  expect(screen.getByRole("link", { name: "Open the flow" })).toHaveAttribute(
    "href",
    detailOf(SHIP_ID),
  );
  expect(
    screen.getByRole("link", { name: "New conversation" }),
  ).toHaveAttribute("href", `${editOf(SHIP_ID)}?conversation=new`);
  expect(screen.getByRole("button", { name: "Archive" })).toBeVisible();
});

it("shows the whole graph, down to half its size, rather than its first steps alone", async () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(620);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(280);
  host.changes.mockResolvedValue({ ...CHANGES, sinceRequest: LAST });
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [conversationOf()],
  });
  renderAt(conversationAt(SHIP_ID));

  await vi.waitFor(() => {
    expect(nodeOf("implement")).toBeInTheDocument();
  });
  const shown = Number.parseInt(
    screen.getByRole("group", { name: "Zoom" }).textContent,
    10,
  );
  expect(shown).toBeGreaterThanOrEqual(50);
  expect(shown).toBeLessThan(85);
});

it("names a script by its step id, and leaves the change to its badge", async () => {
  host.changes.mockResolvedValue({
    ...CHANGES,
    sinceRequest: {
      ...LAST,
      steps: [
        stepOf({
          id: "print",
          kind: "script",
          skill: "./scripts/ship/print-winner.sh",
          change: "added",
        }),
      ],
    },
  });
  renderAt(editOf(SHIP_ID));

  await screen.findByRole("button", { name: /^print/u });
  expect(nodeOf("print")).toHaveTextContent("printaddedScript");
  expect(nodeOf("print")).not.toHaveAttribute("data-tone");
});

it("starts each added link with a dot, so it does not differ by colour alone", async () => {
  host.changes.mockResolvedValue({ ...CHANGES, sinceRequest: LAST });
  renderAt(editOf(SHIP_ID));

  await screen.findByText(/link changed/u, { selector: "p" });
  const edges = screen.getAllByTestId("flow-edge");
  const added = edges.filter((edge) => edge.dataset.change === "added");
  const others = edges.filter((edge) => edge.dataset.change !== "added");
  expect(added.length).toBeGreaterThan(0);
  for (const edge of added) {
    expect(edge).toHaveAttribute(
      "marker-start",
      expect.stringMatching(/-added\)$/),
    );
  }
  for (const edge of others) {
    expect(edge).not.toHaveAttribute("marker-start");
  }
});

it("shows a step's change under the graph once it is clicked", async () => {
  host.changes.mockResolvedValue({ ...CHANGES, sinceRequest: LAST });
  renderAt(editOf(SHIP_ID));

  await screen.findByText(/link changed/u, { selector: "p" });
  await userEvent.click(nodeOf("plan"));

  const panel = screen.getByRole("region", { name: "Change of /plan" });
  expect(panel).toHaveTextContent("Added");
  expect(panel).toHaveTextContent("Write the plan.");
  expect(panel).not.toHaveTextContent("Its lines are the same.");
  expect(nodeOf("plan")).toHaveAttribute("aria-pressed", "true");

  await userEvent.click(nodeOf("research"));
  expect(
    screen.getByRole("region", { name: "Change of /research" }),
  ).toHaveTextContent("Its lines are the same.");
});

it("says Claude is writing a flow that is not there yet, and offers no other conversation", async () => {
  host.get.mockResolvedValue(null);
  host.changes.mockResolvedValue(null);
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [
      working(conversationOf({ purpose: "new", written: false })),
    ],
  });
  renderAt(conversationAt(SHIP_ID));

  expect(await screen.findByText("Claude is writing the flow…")).toBeVisible();
  expect(
    screen.getByText("The first step shows here once it is written."),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Archive" })).toBeVisible();
  expect(
    screen.queryByRole("link", { name: "New conversation" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Open the flow" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "ship" })).not.toBeInTheDocument();
});

it("names the agent of the conversation, whatever agent the next one would have", async () => {
  const conversation = conversationOf();
  const { task } = conversation;
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [
      working({
        ...conversation,
        task: {
          ...task,
          sessions: task.sessions.map((session) => ({
            ...session,
            agent: "codex",
          })),
        },
      }),
    ],
  });
  renderAt(conversationAt(SHIP_ID));

  expect(await screen.findByText("Codex is changing the flow…")).toBeVisible();
  expect(screen.getByRole("main", { name: "Edit with Codex" })).toBeVisible();
});

it("says Claude is changing the flow while it works", async () => {
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [working(conversationOf())],
  });
  renderAt(conversationAt(SHIP_ID));

  expect(await screen.findByText("Claude is changing the flow…")).toBeVisible();
});

it("still opens the conversation of a flow that is gone, and says so", async () => {
  host.get.mockResolvedValue(null);
  host.changes.mockResolvedValue(null);
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [conversationOf()],
  });
  renderAt(conversationAt(SHIP_ID));

  expect(await screen.findByText("Conversation")).toBeVisible();
  expect(
    await screen.findByText("This flow is no longer there."),
  ).toBeVisible();
  expect(screen.queryByLabelText("What changed")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "ship" }));
  await screen.findByRole("main", { name: "Flow" });
  expect(screen.getByText("This flow is no longer there.")).toBeVisible();
});

it("frames the error of the flow with its line, and asks Claude to fix it in a new conversation", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    problem: BROKEN.reason,
    problemDetail: BROKEN,
    localChanges: null,
  });
  host.changeFlow.mockReturnValue(new Promise(() => undefined));
  renderAt(detailOf(SHIP_ID));

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(problem).toHaveTextContent(".verdikt/flows/ship.yaml · line 4");
  const fix = await within(problem).findByRole("button", {
    name: "Fix with Claude",
  });
  await vi.waitFor(() => {
    expect(fix).toBeEnabled();
  });
  await userEvent.click(fix);

  await vi.waitFor(() => {
    expect(host.changeFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        flowId: SHIP_ID,
        request: "Fix this flow so that Verdikt accepts it. Keep what it does.",
      }),
    );
  });
});

it.each([
  { where: "both versions", problemDetail: BROKEN },
  { where: "the local version only", problemDetail: null },
])(
  "frames once the error of a flow not pushed, in $where",
  async ({ problemDetail }) => {
    host.get.mockResolvedValue({
      ...SHIP,
      problemDetail,
      localChanges: {
        files: SHIP.localChanges?.files ?? [],
        stepCount: 0,
        problem: BROKEN.reason,
        problemDetail: BROKEN,
      },
    });
    renderAt(detailOf(SHIP_ID));

    await screen.findByRole("region", { name: "Local changes" });
    expect(screen.getAllByRole("region", { name: "Problem" })).toHaveLength(1);
    expect(
      await screen.findAllByRole("button", { name: "Fix with Claude" }),
    ).toHaveLength(1);
    expect(
      screen.getByText("Fix the file: the steps come back on their own."),
    ).toBeVisible();
  },
);

it("offers no fix for an error the local changes already fix", async () => {
  host.get.mockResolvedValue({ ...SHIP, stepCount: 0, problemDetail: BROKEN });
  renderAt(detailOf(SHIP_ID));

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(problem).toHaveTextContent(
    "Your local changes fix it, once they are pushed.",
  );
  expect(
    screen.queryByRole("button", { name: "Fix with Claude" }),
  ).not.toBeInTheDocument();
});

const UNREADABLE: FlowDetail = {
  ...SHIP,
  stepCount: 0,
  problem: BROKEN.reason,
  problemDetail: BROKEN,
  localChanges: null,
};

it("keeps the error in view while Claude fixes a flow that never read, without offering to fix it twice", async () => {
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [working(conversationOf())],
  });
  host.get.mockResolvedValue(UNREADABLE);
  renderAt(conversationAt(SHIP_ID));

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(screen.getByText("Claude is changing the flow…")).toBeVisible();
  expect(problem).toHaveTextContent("line 4");
  expect(
    within(problem).queryByRole("button", { name: "Fix with Claude" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByText("The first step shows here once it is written."),
  ).not.toBeInTheDocument();
});

it("frames the error of a step beside the graph, with its line and Fix with Claude", async () => {
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [conversationOf()],
  });
  host.get.mockResolvedValue({ ...UNREADABLE, stepCount: 2 });
  renderAt(conversationAt(SHIP_ID));

  const problem = await screen.findByRole("region", { name: "Problem" });
  expect(problem).toHaveTextContent("line 4");
  expect(problem).toHaveTextContent(
    "The flow cannot be launched until this is fixed.",
  );
  expect(
    within(problem).getByRole("button", { name: "Fix with Claude" }),
  ).toBeVisible();
  expect(nodeOf("review")).toBeInTheDocument();
});

it("keeps the last flow that read while Claude's file is broken, and frames the error once it stops", async () => {
  host.tasks.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [working(conversationOf())],
  });
  const view = renderAt(conversationAt(SHIP_ID));

  await screen.findByText("Claude is changing the flow…");
  await vi.waitFor(() => {
    expect(nodeOf("review")).toBeInTheDocument();
  });
  act(() => {
    view.show(UNREADABLE);
  });
  expect(nodeOf("review")).toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Problem" }),
  ).not.toBeInTheDocument();

  act(() => {
    view.list({
      tasks: [],
      toolConversations: [],
      automationRuns: [],
      flowConversations: [conversationOf()],
    });
  });
  expect(await screen.findByRole("region", { name: "Problem" })).toBeVisible();
});

it("shows the local changes of a flow as a graph against its base, and as a text diff", async () => {
  renderAt(detailOf(SHIP_ID));

  const section = await screen.findByRole("region", { name: "Local changes" });
  expect(
    await within(section).findByLabelText("What changed"),
  ).toHaveTextContent("1 step changed");

  await userEvent.click(
    within(section).getByRole("button", { name: "Text diff" }),
  );
  expect(
    within(section).getByRole("button", { name: "Text diff" }),
  ).toHaveAttribute("aria-current", "page");
  expect(
    within(section).queryByLabelText("What changed"),
  ).not.toBeInTheDocument();
});

it("dims every step of the local changes when only a script of the flow changed", async () => {
  host.changes.mockResolvedValue({
    ...CHANGES,
    base: {
      trustTools: null,
      steps: [stepOf({ id: "research", change: "same" })],
      count: { added: 0, changed: 0, removed: 0, linksChanged: 0 },
    },
  });
  renderAt(detailOf(SHIP_ID));

  await screen.findByLabelText("What changed");
  expect(nodeOf("research")).toHaveAttribute("data-dimmed", "true");
});

it("keeps the legend of the local changes to its three marks", async () => {
  renderAt(detailOf(SHIP_ID));

  const section = await screen.findByRole("region", { name: "Local changes" });
  await within(section).findByLabelText("What changed");
  expect(section).toHaveTextContent(
    /\+ added ~ changed − removed1 step changed/u,
  );
});

it.each(["Graph", "Text diff"])(
  "shows the text of a script at once, then the flow file in the view it had: %s",
  async (view) => {
    const script = ".verdikt/scripts/lint.sh";
    const { localChanges } = SHIP;
    if (localChanges === null) {
      throw new Error("the flow has local changes");
    }
    host.get.mockResolvedValue({
      ...SHIP,
      localChanges: {
        ...localChanges,
        files: [
          ...localChanges.files,
          {
            path: script,
            change: "changed",
            discarded: true,
            digest: "d2",
            diff: {
              added: 1,
              removed: 0,
              lines: [
                { change: "added", before: null, after: 1, text: "pnpm lint" },
              ],
            },
          },
        ],
      },
    });
    renderAt(detailOf(SHIP_ID));
    const section = await screen.findByRole("region", {
      name: "Local changes",
    });
    await userEvent.click(within(section).getByRole("button", { name: view }));

    await userEvent.click(
      within(section).getByRole("button", { name: /lint\.sh/u }),
    );
    expect(
      within(section).getByRole("region", { name: `Changes to ${script}` }),
    ).toBeInTheDocument();
    expect(
      within(section).queryByRole("button", { name: "Graph" }),
    ).not.toBeInTheDocument();

    await userEvent.click(
      within(section).getByRole("button", { name: /ship\.yaml/u }),
    );
    expect(within(section).getByRole("button", { name: view })).toHaveAttribute(
      "aria-current",
      "page",
    );
  },
);

it("says there is no graph when one version of the file does not read", async () => {
  host.changes.mockResolvedValue({ ...CHANGES, base: null });
  renderAt(detailOf(SHIP_ID));
  expect(
    await screen.findByText(
      "One version of the flow file does not read: there is no graph to compare.",
    ),
  ).toBeVisible();
});

it("says there is no graph when the repo has no base ref to compare with", async () => {
  host.changes.mockResolvedValue({ ...CHANGES, base: null, baseRef: null });
  renderAt(detailOf(SHIP_ID));
  expect(
    await screen.findByText(
      "This repo has no base ref to compare the flow with.",
    ),
  ).toBeVisible();
});

import type {
  ChangedStep,
  ClaudeModels,
  CreatedTask,
  FlowChanges,
  FlowChangesRead,
  FlowComparison,
  FlowDetail,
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

const host = vi.hoisted(() => ({
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail | null>>(),
  changes: vi.fn<(input: { id: string }) => Promise<FlowChangesRead>>(),
  changeFlow: vi.fn<(input: ChangeFlowInput) => Promise<CreatedTask>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      get: (input) => host.get(input),
      changes: (input) => host.changes(input),
    },
    task: { changeFlow: (input) => host.changeFlow(input) },
    preference: { get: () => Promise.resolve(PREFERENCES) },
    claudeCode: { models: () => Promise.resolve(MODELS) },
    openIn: { list: () => Promise.resolve(OPEN_IN) },
  });
});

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
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5f60718" },
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  defaults: { model: null, effort: null, permissions: null },
  problemDetail: null,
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
    change,
    linkChanged: false,
    diff: NO_LINES,
    ...rest,
  };
}

const LAST: FlowComparison = {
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
  steps: [
    stepOf({ id: "research", change: "same" }),
    stepOf({ id: "review", change: "changed" }),
  ],
  count: { added: 0, changed: 1, removed: 0, linksChanged: 0 },
};

const CHANGES: FlowChanges = {
  baseRef: "origin/main",
  base: BASE,
  lastChange: {
    taskId: "t1",
    sessionId: "s1",
    askedAt: "2026-12-19T10:00:00.000Z",
    comparison: LAST,
  },
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.get.mockReset();
  host.get.mockResolvedValue(SHIP);
  host.changes.mockReset();
  host.changes.mockResolvedValue(CHANGES);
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
  const editRoute = createRoute({
    getParentRoute: () => appRoute,
    path: "/flows/$flowId/edit",
    component: FlowEditContainer,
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
  return { pathname: () => router.state.location.pathname };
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

it("opens Edit this flow from the page of a project flow", async () => {
  const view = renderAt(detailOf(SHIP_ID));

  await userEvent.click(
    await screen.findByRole("link", { name: "Edit this flow" }),
  );

  await vi.waitFor(() => {
    expect(view.pathname()).toBe(editOf(SHIP_ID));
  });
  expect(
    await screen.findByRole("main", { name: "Edit flow" }),
  ).toHaveTextContent(".verdikt/flows/ship.yaml · local changes, not pushed");
});

it("offers no Edit this flow on the page of a personal flow", async () => {
  host.get.mockResolvedValue({
    ...SHIP,
    id: "personal::ship",
    level: "personal",
  });
  renderAt(detailOf("personal::ship"));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  expect(
    screen.queryByRole("link", { name: "Edit this flow" }),
  ).not.toBeInTheDocument();
});

it("shows the graph of what the last change did, each step marked, the rest dimmed", async () => {
  renderAt(editOf(SHIP_ID));

  expect(await screen.findByLabelText("What changed")).toHaveTextContent(
    "1 step added · 1 removed · 1 link changed",
  );
  const compare = screen.getByRole("group", { name: "Compare with" });
  expect(
    within(compare).getByRole("button", { name: "Before the last change" }),
  ).toHaveAttribute("aria-current", "page");
  expect(nodeOf("plan")).toHaveTextContent("added");
  expect(nodeOf("implement")).toHaveTextContent("removed");
  expect(nodeOf("research")).toHaveTextContent("link changed");
  expect(nodeOf("research")).toHaveAttribute("data-dimmed", "false");
});

it("starts each added link with a dot, so it does not differ by colour alone", async () => {
  renderAt(editOf(SHIP_ID));

  await screen.findByLabelText("What changed");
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
  expect(screen.getByText(/a new link starts with a dot/)).toBeVisible();
});

it("shows a step's change beside the graph once it is clicked", async () => {
  renderAt(editOf(SHIP_ID));

  await screen.findByLabelText("What changed");
  await userEvent.click(nodeOf("plan"));

  const panel = screen.getByRole("region", { name: "Change of /plan" });
  expect(panel).toHaveTextContent("Added");
  expect(panel).toHaveTextContent("Write the plan.");
  expect(panel).not.toHaveTextContent("Its lines are the same.");
  expect(nodeOf("plan")).toHaveAttribute("aria-pressed", "true");

  await userEvent.click(nodeOf("research"));
  expect(
    screen.getByRole("region", { name: "Change of /research" }),
  ).toHaveTextContent("Unchangedlink changed");
  expect(screen.getByText("Its lines are the same.")).toBeVisible();
});

it("compares with the base ref once it is chosen", async () => {
  renderAt(editOf(SHIP_ID));

  await screen.findByLabelText("What changed");
  await userEvent.click(screen.getByRole("button", { name: "origin/main" }));

  expect(screen.getByLabelText("What changed")).toHaveTextContent(
    "1 step changed",
  );
  expect(nodeOf("research")).toHaveAttribute("data-dimmed", "true");
});

it("compares with the base ref alone when no change was asked of the flow", async () => {
  host.changes.mockResolvedValue({ ...CHANGES, lastChange: null });
  renderAt(editOf(SHIP_ID));

  expect(await screen.findByLabelText("What changed")).toHaveTextContent(
    "1 step changed",
  );
  expect(
    screen.queryByRole("button", { name: "Before the last change" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Open the session" }),
  ).not.toBeInTheDocument();
});

it("says there is no graph when one version of the file does not read", async () => {
  host.changes.mockResolvedValue({
    baseRef: "origin/main",
    base: null,
    lastChange: null,
  });
  renderAt(editOf(SHIP_ID));

  expect(
    await screen.findByText(
      "One version of the flow file does not read: there is no graph to compare.",
    ),
  ).toBeInTheDocument();
});

it("says the repo has no base ref to compare with", async () => {
  host.changes.mockResolvedValue({
    baseRef: null,
    base: null,
    lastChange: null,
  });
  renderAt(editOf(SHIP_ID));

  expect(
    await screen.findByText(
      "This repo has no base ref to compare the flow with.",
    ),
  ).toBeInTheDocument();
});

it("opens the session of the last change, the editor or the flow from the footer", async () => {
  const view = renderAt(editOf(SHIP_ID));

  await screen.findByLabelText("What changed");
  expect(screen.getByRole("button", { name: "Discard changes" })).toBeEnabled();
  expect(screen.getByRole("link", { name: "Done" })).toHaveAttribute(
    "href",
    detailOf(SHIP_ID),
  );
  await userEvent.click(screen.getByRole("link", { name: "Open the session" }));

  await vi.waitFor(() => {
    expect(view.pathname()).toBe("/tasks/t1/sessions/s1");
  });
});

it("shows the local changes of a flow as a graph against its base, and as a text diff", async () => {
  renderAt(detailOf(SHIP_ID));

  const section = await screen.findByRole("region", { name: "Local changes" });
  expect(
    await within(section).findByLabelText("What changed"),
  ).toHaveTextContent("1 step changed");
  expect(section).toHaveTextContent("From the last Change this flow");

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

it("asks Claude to change a project flow in a new task on the checkout, and opens its session", async () => {
  host.changeFlow.mockResolvedValue({
    id: "t1",
    sessionId: "s1",
  } as unknown as CreatedTask);
  const view = renderAt(editOf(SHIP_ID));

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
  renderAt(editOf(SHIP_ID));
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

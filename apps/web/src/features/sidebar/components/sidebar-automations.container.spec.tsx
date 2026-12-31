import type {
  Automation,
  Occurrence,
  RunsOfTasks,
  Session,
  Task,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import {
  automation,
  occurrence,
  triggeredAutomation,
  triggerEvent,
} from "~/__tests__/automations";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";

const REPORT = "00000000-0000-4000-8000-000000000001";
const RUN_TASK = "0190a4c0-0000-7000-8000-000000000001";
const PLAIN_TASK = "0190a4c0-0000-7000-8000-000000000002";
const HELD = "00000000-0000-4000-8000-0000000000a2";
const RUN_TITLE = "The export of a large report fails";

const host = vi.hoisted(() => ({
  tasks: vi.fn<
    () => Promise<{
      tasks: Task[];
      flowConversations: [];
      toolConversations: [];
      automationRuns: string[];
    }>
  >(),
  automations: vi.fn<() => Promise<{ automations: Automation[] }>>(),
  runsOfTasks: vi.fn<() => Promise<RunsOfTasks>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    task: { list: () => host.tasks() },
    automation: {
      list: () => host.automations(),
      runsOfTasks: () => host.runsOfTasks(),
    },
    server: { get: () => Promise.resolve({ connections: [], shown: null }) },
  });
});

function task(id: string, title: string): Task {
  return {
    id,
    title,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "client-reports",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: `/w/${id}`,
      failure: null,
    },
    state: "on",
  };
}

const TASKS = [
  task(RUN_TASK, RUN_TITLE),
  task(PLAIN_TASK, "Search in the settings"),
];

function ran(changes: Partial<Occurrence> = {}): Occurrence {
  return occurrence({ task: { id: RUN_TASK, place: "live" }, ...changes });
}

beforeAll(async () => {
  await import("~/features/sidebar/sidebar.container");
}, 60_000);

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  host.tasks.mockReset();
  host.tasks.mockResolvedValue({
    tasks: TASKS,
    flowConversations: [],
    toolConversations: [],
    automationRuns: [RUN_TASK],
  });
  host.automations.mockReset();
  host.automations.mockResolvedValue({
    automations: [automation({ runs: [ran()] })],
  });
  host.runsOfTasks.mockReset();
  host.runsOfTasks.mockResolvedValue({ runs: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderSidebar(path = "/") {
  const { TooltipProvider } = await import("~/components/ui/tooltip");
  const { SidebarContainer } =
    await import("~/features/sidebar/sidebar.container");
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <SidebarContainer footer={null} />
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren(
      [
        "/",
        "/archived/tasks/$archivedTaskId",
        "/automations",
        "/automations/$automationId",
        "/automations/$automationId/runs/$occurrenceId",
        "/tasks/$taskId",
        "/tasks/$taskId/sessions/$sessionId",
      ].map((at) => createRoute({ getParentRoute: () => rootRoute, path: at })),
    ),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const view = render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const tree = await screen.findByRole("tree", { name: "Tasks" });
  return { ...view, router, tree };
}

function names(tree: HTMLElement): (string | null)[] {
  return within(tree)
    .getAllByRole("treeitem")
    .map((item) => item.getAttribute("aria-label") ?? item.textContent.trim());
}

function row(name: RegExp | string): HTMLElement {
  return screen.getByRole("treeitem", { name });
}

function chevronOf(item: HTMLElement): HTMLElement {
  return within(item).getByTestId("chevron");
}

it("nests a run under its automation, by its date, and leaves the other tasks where they are", async () => {
  const { tree } = await renderSidebar();
  await screen.findByRole("treeitem", { name: /^Client report/ });

  expect(names(tree)).toEqual([
    "Tasks 1",
    "Search in the settings",
    "Automations 1",
    "Client report",
    "2026-12-25 08h00m, Done",
  ]);
});

it("names a run by its event, in full on hover", async () => {
  host.automations.mockResolvedValue({
    automations: [
      triggeredAutomation(
        {},
        { runs: [ran({ trigger: "event", event: triggerEvent() })] },
      ),
    ],
  });
  await renderSidebar();

  const run = await screen.findByRole("treeitem", {
    name: "Refund sent twice on retry, Done",
  });
  expect(within(run).getByRole("link")).toHaveAttribute(
    "title",
    "Refund sent twice on retry",
  );
});

it("says why a trigger stopped", async () => {
  host.automations.mockResolvedValue({
    automations: [
      triggeredAutomation({
        stop: { reason: "key-refused", since: ran().namedAt, problem: null },
      }),
    ],
  });
  await renderSidebar();

  expect(
    await screen.findByRole("img", { name: "Stopped: key refused" }),
  ).toBeInTheDocument();
});

it("never shows a run under Tasks before the automations are known", async () => {
  const list = Promise.withResolvers<{ automations: Automation[] }>();
  host.automations.mockReturnValue(list.promise);
  const { tree } = await renderSidebar();

  expect(names(tree)).toEqual(["Tasks 1", "Search in the settings"]);

  list.resolve({ automations: [automation({ runs: [ran()] })] });
  await screen.findByRole("treeitem", { name: "2026-12-25 08h00m, Done" });
  expect(
    screen.queryByRole("treeitem", { name: RUN_TITLE }),
  ).not.toBeInTheDocument();
});

it("puts the run of a removed automation back under Tasks", async () => {
  host.automations.mockResolvedValue({ automations: [] });
  host.runsOfTasks.mockResolvedValue({
    runs: [
      {
        taskId: RUN_TASK,
        occurrenceId: HELD,
        automationId: REPORT,
        automationName: "Client report",
        eventTitle: null,
        namedAt: ran().namedAt,
        automationRemoved: true,
      },
    ],
  });
  const { tree } = await renderSidebar();
  await screen.findByRole("treeitem", { name: RUN_TITLE });

  expect(names(tree)).toEqual(["Tasks 2", RUN_TITLE, "Search in the settings"]);
});

it("folds a group and an automation from the pointer and the keyboard, and keeps the folds", async () => {
  const { tree, unmount } = await renderSidebar();
  await screen.findByRole("treeitem", { name: /^Client report/ });

  fireEvent.click(chevronOf(row(/^Client report/)));
  expect(row(/^Client report/)).toHaveAttribute("aria-expanded", "false");
  expect(names(tree)).not.toContain("2026-12-25 08h00m, Done");

  fireEvent.click(row("Tasks 1"));
  expect(names(tree)).toEqual(["Tasks 1", "Automations 1", "Client report"]);

  unmount();
  vi.resetModules();
  const view = await renderSidebar();
  await screen.findByRole("treeitem", { name: /^Client report/ });
  expect(names(view.tree)).toEqual([
    "Tasks 1",
    "Automations 1",
    "Client report",
  ]);

  fireEvent.keyDown(view.tree, { key: "ArrowUp" });
  fireEvent.keyDown(view.tree, { key: "ArrowRight" });
  expect(view.router.state.location.pathname).toBe("/");
});

it("opens the history from an automation without changing its fold, and the page of a held run", async () => {
  host.automations.mockResolvedValue({
    automations: [
      automation({
        runs: [occurrence({ id: HELD, status: "held" }), ran()],
      }),
    ],
  });
  const { router } = await renderSidebar();
  await screen.findByRole("treeitem", { name: /^Client report/ });
  fireEvent.click(chevronOf(row(/^Client report/)));

  fireEvent.click(screen.getByRole("link", { name: "Client report" }));
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/automations/${REPORT}`);
  });
  await vi.waitFor(() => {
    expect(
      screen.getByRole("link", { name: /^Automations/ }),
    ).not.toHaveAttribute("aria-current");
  });
  expect(row(/^Client report/)).toHaveAttribute("aria-expanded", "false");
  expect(row(/^Client report/)).toHaveAttribute("aria-selected", "true");
  expect(row(/^Client report/)).toHaveAccessibleName(/A run waits for you/);

  fireEvent.click(chevronOf(row(/^Client report/)));
  const held = await screen.findByRole("treeitem", {
    name: /^2026-12-25 08h00m, Not started/,
  });
  fireEvent.click(within(held).getByRole("link"));
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/automations/${REPORT}/runs/${HELD}`,
    );
  });
  expect(row(/^2026-12-25 08h00m, Not started/)).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

it("selects the automation, and not Archived, for an archived run opened from its history", async () => {
  host.runsOfTasks.mockResolvedValue({
    runs: [
      {
        taskId: PLAIN_TASK,
        occurrenceId: HELD,
        automationId: REPORT,
        automationName: "Client report",
        eventTitle: null,
        namedAt: ran().namedAt,
        automationRemoved: false,
      },
    ],
  });
  const { router } = await renderSidebar(
    `/archived/tasks/${PLAIN_TASK}?from=automation`,
  );

  await vi.waitFor(() => {
    expect(row(/^Client report/)).toHaveAttribute("aria-selected", "true");
  });
  const archived = screen.getByRole("link", { name: "Archived" });
  expect(archived).not.toHaveAttribute("aria-current");

  router.history.push(`/archived/tasks/${PLAIN_TASK}`);
  await vi.waitFor(() => {
    expect(archived).toHaveAttribute("aria-current", "page");
  });
  expect(row(/^Client report/)).toHaveAttribute("aria-selected", "false");
});

it("opens the task of a run on Enter, and selects the run for its sessions", async () => {
  const { router, tree } = await renderSidebar(
    `/tasks/${RUN_TASK}/sessions/${HELD}`,
  );
  const run = await screen.findByRole("treeitem", {
    name: "2026-12-25 08h00m, Done",
  });
  expect(run).toHaveAttribute("aria-selected", "true");

  fireEvent.keyDown(tree, { key: "Enter" });

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/tasks/${RUN_TASK}`);
  });
});

it("says why an automation is paused", async () => {
  host.automations.mockResolvedValue({
    automations: [
      automation({
        pause: {
          reason: "input-missing",
          inputs: [{ name: "sheet", label: "Sheet", kind: "missing" }],
          problem: null,
        },
      }),
    ],
  });
  await renderSidebar();

  expect(
    await screen.findByRole("img", { name: "Paused: needs Sheet" }),
  ).toBeInTheDocument();
});

it("keeps a session that waits in sight when its run is folded away", async () => {
  const waiting: Session = {
    id: HELD,
    title: "Write the report",
    status: "needs-input",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-12-25T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
  host.tasks.mockResolvedValue({
    tasks: [{ ...task(RUN_TASK, RUN_TITLE), sessions: [waiting] }],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  await renderSidebar();

  expect(
    await screen.findByRole("treeitem", {
      name: "2026-12-25 08h00m, Done, 1 session needs you",
    }),
  ).toBeInTheDocument();
  expect(
    within(row(/^Client report/)).queryByText("1"),
  ).not.toBeInTheDocument();

  fireEvent.click(chevronOf(row(/^Client report/)));
  expect(within(row(/^Client report/)).getByText("1")).toBeInTheDocument();

  fireEvent.click(row(/^Automations/));
  expect(row(/^Automations/)).toHaveAccessibleName(/1 session needs you/);
});

import type {
  ArchivedAutomation,
  ArchivedList,
  ArchivedRunPage,
  ArchivedRunsInput,
  LabelledTasks,
} from "@repo/sdk";
import type { ConversationsHere } from "@repo/sdk/archive";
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
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { archivedAutomation, occurrence } from "~/__tests__/automations";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { ArchivedContainer } from "~/features/archived/archived.container";
import { ALL_FOLDED } from "~/lib/archived-folds";
import { rememberArchivedFolds } from "~/lib/archived-place";
import {
  archivedSearchMiddlewares,
  validateArchivedSearch,
} from "~/lib/archived-search";
import { archivedQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  shown: { space: null as string | null },
  archived: vi.fn<(input: { orgId: string | null }) => Promise<unknown>>(),
  automations:
    vi.fn<
      (input: { search: string; orgId: string | null }) => Promise<unknown>
    >(),
  runs: vi.fn<(input: ArchivedRunsInput) => Promise<ArchivedRunPage>>(),
  conversationsHere: vi.fn<() => Promise<ConversationsHere>>(),
  labels: vi.fn<() => Promise<LabelledTasks>>(),
  find: vi.fn<() => Promise<unknown>>(),
  restore: vi.fn<(input: { taskId: string }) => Promise<unknown>>(),
  restoreSession:
    vi.fn<(input: { taskId: string; sessionId: string }) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  return {
    hostConnectionStatus: () => "connected",
    hostPlatform: "darwin",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils({
      task: {
        archived: (input: { orgId: string | null }) => host.archived(input),
        list: () => new Promise(() => undefined),
        restore: (input: { taskId: string }) => host.restore(input),
        restoreSettled: () => new Promise(() => undefined),
        restoreWorktree: () => new Promise(() => undefined),
        worktreePresence: () => new Promise(() => undefined),
        restoreRun: () => new Promise(() => undefined),
      },
      session: {
        restore: (input: { taskId: string; sessionId: string }) =>
          host.restoreSession(input),
      },
      automation: {
        archived: (input: { search: string; orgId: string | null }) =>
          host.automations(input),
        archivedRuns: (input: ArchivedRunsInput) => host.runs(input),
      },
      archive: { conversationsHere: () => host.conversationsHere() },
      agentProvider: {
        list: () => Promise.resolve({ agents: AGENTS }),
        find: () => host.find(),
      },
      server: {
        get: () =>
          Promise.resolve({ connections: [], shown: host.shown.space }),
      },
      label: { tasks: () => host.labels() },
    } as never),
  };
});

const NORTHWIND_ID = "0190a4c0-0000-7000-8000-0000000000ff";

const LOGIN_ID = "0190a4c0-0000-7000-8000-000000000002";

const ARCHIVED: ArchivedList = {
  tasks: [
    {
      id: "0190a4c0-0000-7000-8000-000000000001",
      title: "Rate card export",
      repoName: "platform",
      flowName: null,
      sessionCount: 2,
      documentCount: 4,
      onCheckout: false,
      archivedAt: "2026-11-12T12:00:00.000Z",
    },
    {
      id: "0190a4c0-0000-7000-8000-000000000002",
      title: "Fix login redirect loop",
      repoName: "widget",
      flowName: null,
      sessionCount: 1,
      documentCount: 3,
      onCheckout: false,
      archivedAt: "2026-11-08T12:00:00.000Z",
    },
  ],
  sessions: [
    {
      id: "0190a4c0-0000-7000-8000-000000000011",
      title: "Benchmark against staging",
      taskId: "0190a4c0-0000-7000-8000-000000000021",
      taskTitle: "Rate limiting on the public API",
      repoName: "platform",
      archivedAt: "2026-11-14T12:00:00.000Z",
    },
  ],
  flowConversations: [],
  toolConversations: [],
};

function withAutomations(automations: ArchivedAutomation[]): void {
  host.automations
    .mockReset()
    .mockImplementation(({ search }) =>
      Promise.resolve({ search, automations }),
    );
}

function taskIdOf(index: number): string {
  return `0190a4c0-0000-7000-8000-${String(index).padStart(12, "0")}`;
}

function runsPage({
  automationId,
  skip,
  limit,
}: ArchivedRunsInput): Promise<ArchivedRunPage> {
  return Promise.resolve({
    runs: Array.from({ length: limit }, (_, at) => ({
      documentCount: 1,
      occurrence: occurrence({
        id: `00000000-0000-4000-8000-${String(skip + at).padStart(12, "0")}`,
        automationId,
        namedAt: new Date(2026, 11, 24 - skip - at, 8, 0).toISOString(),
        task: { id: taskIdOf(skip + at), place: "archived" },
      }),
    })),
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(600);
  }
  host.shown.space = null;
  host.archived.mockReset();
  host.archived.mockResolvedValue(ARCHIVED);
  withAutomations([]);
  host.runs.mockReset().mockImplementation(runsPage);
  rememberArchivedFolds(null, ALL_FOLDED);
  host.conversationsHere
    .mockReset()
    .mockReturnValue(new Promise(() => undefined));
  host.labels.mockReset().mockResolvedValue({ tasks: [] });
  host.find.mockReset();
  host.find.mockResolvedValue({
    installation: {
      agent: "Claude",
      path: "/usr/local/bin/claude",
      version: "2.1.0",
    },
  });
  host.restore.mockReset();
  host.restore.mockReturnValue(new Promise(() => undefined));
  host.restoreSession.mockReset();
  host.restoreSession.mockReturnValue(new Promise(() => undefined));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
  const archivedRoute = createRoute({
    getParentRoute: () => appRoute,
    path: "/archived/",
    validateSearch: validateArchivedSearch,
    search: { middlewares: archivedSearchMiddlewares },
    component: ArchivedContainer,
  });
  const history = createMemoryHistory({ initialEntries: [path] });
  const router = createRouter({
    routeTree: rootRoute.addChildren([appRoute.addChildren([archivedRoute])]),
    history,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, history, queryClient };
}

function names(): (string | null)[] {
  return within(screen.getByRole("list", { name: "Archived" }))
    .getAllByRole("listitem")
    .map((item) => item.textContent);
}

async function field(): Promise<HTMLInputElement> {
  const input = await screen.findByRole("textbox", { name: "Search archived" });
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("The search field is not an input");
  }
  return input;
}

async function typeInto(input: HTMLInputElement, text: string): Promise<void> {
  for (const char of text) {
    fireEvent.change(input, { target: { value: input.value + char } });
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("ArchivedContainer", () => {
  it("shows which row is being restored as soon as Restore is clicked, and leaves the others free", async () => {
    renderAt("/archived");
    const rows = within(
      await screen.findByRole("list", { name: "Archived" }),
    ).getAllByRole("button", { name: "Restore" });

    fireEvent.click(rows[0] as HTMLElement);
    fireEvent.click(rows[2] as HTMLElement);

    await vi.waitFor(() => {
      expect(rows[0]).toHaveAttribute("aria-busy", "true");
      expect(rows[2]).toHaveAttribute("aria-busy", "true");
    });
    expect(rows[1]).not.toHaveAttribute("aria-busy");
  });

  it("lists every archived task and session under a header with their total", async () => {
    renderAt("/archived");

    expect(
      await screen.findByRole("heading", { name: "Archived tasks" }),
    ).toHaveTextContent("Tasks 2");
    expect(
      screen.getByRole("heading", { name: "Archived sessions" }),
    ).toHaveTextContent("Sessions 1");
    expect(screen.getByRole("main", { name: "Archived" })).toBeInTheDocument();
    expect(screen.getByRole("banner")).toHaveTextContent("Archived3");
    expect(names()).toEqual([
      "Tasks 2",
      expect.stringContaining("Rate card export"),
      expect.stringContaining("Fix login redirect loop"),
      "Sessions 1",
      expect.stringContaining("Benchmark against staging"),
    ]);
  });

  it("shows the labels of a task on its row, the first ones when it has many, and finds it by them", async () => {
    host.labels.mockResolvedValue({
      tasks: [
        {
          taskId: LOGIN_ID,
          editable: true,
          nameable: true,
          labels: ["orbit", "urgent", "beta", "seo"].map((key) => ({
            key,
            value: null,
            origin: "hand",
            by: null,
          })),
        },
      ],
    });
    renderAt("/archived");

    expect(await screen.findByText("orbit")).toBeInTheDocument();
    expect(screen.getByText("urgent")).toBeInTheDocument();
    expect(screen.getByText("+2")).toHaveAttribute("title", "beta, seo");

    fireEvent.change(screen.getByLabelText("Search archived"), {
      target: { value: "seo" },
    });

    await waitFor(() => {
      expect(screen.queryByText("Rate card export")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Fix login redirect loop")).toBeInTheDocument();
  });

  it("filters by name as one types, writes the query into the URL in place, and keeps the total", async () => {
    const { router, history } = renderAt("/archived");
    const input = await field();
    const entries = history.length;

    await typeInto(input, "rate");

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ aq: "rate" });
    });
    expect(input).toHaveValue("rate");
    expect(history.length).toBe(entries);
    await waitFor(() => {
      expect(names()).toEqual([
        "Tasks 1",
        expect.stringContaining("Rate card export"),
        "Sessions 1",
        expect.stringContaining("Benchmark against staging"),
      ]);
    });
    expect(screen.getByRole("banner")).toHaveTextContent("Archived3");
  });

  it("says nothing matches, then brings the list back with Escape and drops aq", async () => {
    const { router } = renderAt("/archived?aq=zzgl");

    expect(
      await screen.findByText("Nothing archived matches “zzgl”"),
    ).toBeInTheDocument();
    fireEvent.keyDown(await field(), { key: "Escape" });

    await waitFor(() => {
      expect(router.state.location.href).toBe("/archived");
    });
    expect(
      await screen.findByRole("heading", { name: "Archived tasks" }),
    ).toBeInTheDocument();
  });

  it("clears the query with the button", async () => {
    const { router } = renderAt("/archived?aq=rate");

    fireEvent.click(
      await screen.findByRole("button", { name: "Clear the search" }),
    );

    await waitFor(() => {
      expect(router.state.location.href).toBe("/archived");
    });
    expect(await field()).toHaveValue("");
  });

  it("says nothing is archived when there is nothing", async () => {
    host.archived.mockResolvedValue({
      tasks: [],
      sessions: [],
      flowConversations: [],
      toolConversations: [],
    });
    renderAt("/archived");

    expect(await screen.findByText("Nothing archived")).toBeInTheDocument();
    expect(screen.getByRole("banner")).toHaveTextContent("Archived0");
  });

  it("reads the list again when it is invalidated", async () => {
    const { queryClient } = renderAt("/archived");
    await screen.findByRole("heading", { name: "Archived sessions" });
    host.archived.mockResolvedValue({ ...ARCHIVED, sessions: [] });

    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: archivedQuery(null).queryKey,
      });
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "Archived sessions" }),
      ).not.toBeInTheDocument();
    });
    expect(host.archived).toHaveBeenCalledTimes(2);
  });

  it("asks the host for the archives of the shown organisation only", async () => {
    host.shown.space = NORTHWIND_ID;
    withAutomations([archivedAutomation({ runs: 1 })]);
    renderAt("/archived?show=automations");

    await screen.findByRole("link", { name: /2026-12-24 08h00m/ });

    expect(host.archived).toHaveBeenCalledWith({ orgId: NORTHWIND_ID });
    expect(host.archived).not.toHaveBeenCalledWith({ orgId: null });
    expect(host.automations).toHaveBeenCalledWith({
      search: "",
      orgId: NORTHWIND_ID,
    });
    expect(host.runs).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: NORTHWIND_ID }),
    );
  });

  it("shows it is loading, then that the list could not be loaded", async () => {
    const answer: { fail: (error: Error) => void } = { fail: () => undefined };
    host.archived.mockReturnValue(
      new Promise((_, reject) => {
        answer.fail = reject;
      }),
    );
    renderAt("/archived");

    expect(
      await screen.findByRole("status", { name: "Loading" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(host.archived).toHaveBeenCalled();
    });
    act(() => {
      answer.fail(new Error("down"));
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Archived tasks could not be loaded.",
    );
  });

  it("takes a task out of the list when its Restore is clicked, and asks the host to restore it", async () => {
    renderAt("/archived");
    await screen.findByRole("heading", { name: "Archived tasks" });

    const [first] = screen.getAllByRole("button", { name: "Restore" });
    if (first === undefined) throw new Error("no Restore");
    fireEvent.click(first);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Archived tasks" }),
      ).toHaveTextContent("Tasks 1");
    });
    expect(host.restore).toHaveBeenCalledWith({
      taskId: "0190a4c0-0000-7000-8000-000000000001",
    });
  });

  it("takes a session out of the list when its Restore is clicked, and asks the host to put it back under its task", async () => {
    renderAt("/archived");
    await screen.findByRole("heading", { name: "Archived sessions" });

    const last = screen.getAllByRole("button", { name: "Restore" }).at(-1);
    if (last === undefined) throw new Error("no Restore");
    fireEvent.click(last);

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "Archived sessions" }),
      ).not.toBeInTheDocument();
    });
    expect(host.restoreSession).toHaveBeenCalledWith({
      taskId: "0190a4c0-0000-7000-8000-000000000021",
      sessionId: "0190a4c0-0000-7000-8000-000000000011",
    });
    expect(host.restore).not.toHaveBeenCalled();
  });

  it("greys Restore out when Claude Code is not installed", async () => {
    host.find.mockResolvedValue({ installation: null });
    renderAt("/archived");
    await screen.findByRole("heading", { name: "Archived tasks" });

    await waitFor(() => {
      expect(
        screen.getAllByRole("button", { name: "Restore" })[0],
      ).toHaveAttribute("aria-disabled", "true");
    });
  });

  const MIXED: ArchivedList = {
    ...ARCHIVED,
    tasks: ARCHIVED.tasks.map((task, index) =>
      index === 0 ? { ...task, flowName: "ship" } : task,
    ),
    toolConversations: [],
    flowConversations: [
      {
        id: "0190a4c0-0000-7000-8000-000000000031",
        flowId: "project:/code/platform:ship",
        flowName: "ship",
        request: "add a judge step",
        place: "platform",
        archivedAt: "2026-11-13T12:00:00.000Z",
      },
    ],
  };

  it("sets the flow runs and the conversations apart, and names the flow of each", async () => {
    host.archived.mockResolvedValue(MIXED);
    renderAt("/archived");

    await screen.findByRole("heading", { name: "Archived tasks" });
    expect(names()).toEqual([
      "Tasks 1",
      expect.stringContaining("Fix login redirect loop"),
      "Flow runs 1",
      expect.stringContaining("Rate card export/ship"),
      "Conversations 1",
      expect.stringContaining("/shipadd a judge step"),
      "Sessions 1",
      expect.stringContaining("Benchmark against staging"),
    ]);
  });

  it("shows only the kind the filter keeps, and holds it in the URL", async () => {
    host.archived.mockResolvedValue(MIXED);
    const { router } = renderAt("/archived");

    fireEvent.click(
      await screen.findByRole("button", { name: "Conversations" }),
    );

    await waitFor(() => {
      expect(names()).toEqual([
        "Conversations 1",
        expect.stringContaining("/shipadd a judge step"),
      ]);
    });
    expect(router.state.location.search).toEqual({ show: "conversations" });
    expect(
      screen.getByRole("button", { name: "Conversations" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("lists the archives before it knows which conversations are here, then says it row by row", async () => {
    const answer = Promise.withResolvers<ConversationsHere>();
    host.archived.mockResolvedValue(MIXED);
    host.conversationsHere.mockReturnValue(answer.promise);
    renderAt("/archived?show=conversations");
    const row = await screen.findByRole("button", { name: "Restore" });
    expect(row).toBeVisible();
    expect(screen.queryByText("Conversation kept")).not.toBeInTheDocument();
    expect(screen.queryByText("Not on this Mac")).not.toBeInTheDocument();

    answer.resolve({
      sessions: [],
      conversationTasks: ["0190a4c0-0000-7000-8000-000000000031"],
    });

    expect(await screen.findByText("Conversation kept")).toBeVisible();
    expect(host.conversationsHere).toHaveBeenCalledTimes(1);
  });

  it("restores a flow conversation from its row", async () => {
    host.archived.mockResolvedValue(MIXED);
    renderAt("/archived?show=conversations");
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));

    await waitFor(() => {
      expect(host.restore).toHaveBeenCalledWith({
        taskId: "0190a4c0-0000-7000-8000-000000000031",
      });
    });
  });

  it("unfolds the runs of an automation in place, by date, and folds them again", async () => {
    withAutomations([archivedAutomation({ runs: 2 })]);
    renderAt("/archived");
    const row = await screen.findByRole("button", { name: /Client report/ });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("banner")).toHaveTextContent("Archived5");

    fireEvent.click(row);

    const run = await screen.findByRole("link", { name: /2026-12-24 08h00m/ });
    expect(run).toHaveAttribute("href", `/archived/tasks/${taskIdOf(0)}`);
    expect(
      screen.getByRole("link", { name: /2026-12-23 08h00m/ }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Done · 1 document")).toHaveLength(2);
    expect(row).toHaveAttribute("aria-expanded", "true");

    fireEvent.keyDown(row, { key: "ArrowLeft" });
    await waitFor(() => {
      expect(run).not.toBeInTheDocument();
    });
  });

  it("reads only the page of runs on screen, whatever the number of runs", async () => {
    withAutomations([archivedAutomation({ runs: 1200 })]);
    renderAt("/archived?show=automations");

    await screen.findByRole("link", { name: /2026-12-24 08h00m/ });

    expect(host.runs.mock.calls).toEqual([
      [expect.objectContaining({ skip: 0, limit: 50 })],
    ]);
    expect(screen.getAllByRole("listitem").length).toBeLessThan(60);
  });

  it("says which runs could not be loaded", async () => {
    withAutomations([archivedAutomation({ runs: 1 })]);
    host.runs.mockRejectedValue(new Error("down"));
    renderAt("/archived?show=automations");

    expect(
      await screen.findByText("This run could not be loaded."),
    ).toBeInTheDocument();
  });

  it("reads the page the user stops on, not the pages scrolled past", async () => {
    withAutomations([archivedAutomation({ runs: 1200 })]);
    renderAt("/archived?show=automations");
    await screen.findByRole("link", { name: /2026-12-24 08h00m/ });
    const list = screen.getByRole("list", { name: "Archived" });

    for (const top of [10_000, 20_000, 40_400]) {
      list.scrollTop = top;
      fireEvent.scroll(list);
    }

    await waitFor(() => {
      expect(host.runs).toHaveBeenCalledTimes(2);
    });
    expect(host.runs).toHaveBeenLastCalledWith(
      expect.objectContaining({ skip: 900 }),
    );
  });

  it("asks the host for the runs of a date, and shows them unfolded", async () => {
    withAutomations([archivedAutomation({ runs: 185, runsFound: 1 })]);
    renderAt("/archived?aq=2026-12-24");

    await screen.findByRole("link", { name: /2026-12-24 08h00m/ });

    expect(host.automations).toHaveBeenLastCalledWith({
      search: "2026-12-24",
      orgId: null,
    });
    expect(host.runs).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "2026-12-24" }),
    );
    expect(names()).toHaveLength(3);
  });

  it("takes a run out as soon as its Restore is clicked", async () => {
    withAutomations([archivedAutomation({ runs: 2 })]);
    renderAt("/archived?show=automations");
    await screen.findByRole("link", { name: /2026-12-24 08h00m/ });

    fireEvent.click(
      screen.getAllByRole("button", { name: "Restore" })[0] as HTMLElement,
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: /2026-12-24 08h00m/ }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole("banner")).toHaveTextContent("Archived4");
    expect(host.restore).toHaveBeenCalledWith({ taskId: taskIdOf(0) });
  });
});

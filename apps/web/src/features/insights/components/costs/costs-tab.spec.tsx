import type {
  Agent,
  CostChoices,
  CostReport,
  CostReportInput,
  CostRow,
  CostScope,
  CostTarget,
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
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS, CLAUDE } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CostsTab } from "~/features/insights/components/costs/costs-tab";
import {
  insightsSearchMiddlewares,
  validateInsightsSearch,
} from "~/lib/insights-search";

const host = vi.hoisted(() => ({
  choices: vi.fn<() => Promise<unknown>>(),
  agents: vi.fn<() => Promise<{ agents: Agent[] }>>(),
  found: [] as string[],
  report: vi.fn<(input: CostReportInput) => Promise<unknown>>(),
  watchChanges: vi.fn<() => Promise<never>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    server: {
      get: () => Promise.resolve({ connections: [], shown: null }),
    },
    agentProvider: {
      list: host.agents,
      find: ({ agent }) =>
        Promise.resolve({
          installation: host.found.includes(agent)
            ? { path: `/usr/local/bin/${agent}`, version: "1.0.0" }
            : null,
        }),
    },
    cost: {
      report: host.report as never,
      choices: host.choices as never,
      watchChanges: host.watchChanges,
    },
  });
});

const MINE: CostScope["space"] = { kind: "mine" };

const NORTHWIND: CostScope["space"] = {
  kind: "organisation",
  orgId: NORTHWIND_ID,
};

const DECEMBER_BARS = [0, 4, 0, 11.5].map((spent, at) => ({
  at: new Date(2026, 11, at + 1).toISOString(),
  usd: spent,
}));

const DIMENSIONS: CostChoices["dimensions"] = [
  {
    by: "flow",
    values: [
      { key: "ship", name: "ship", detail: null },
      { key: null, name: "No flow", detail: null },
    ],
  },
  {
    by: "member",
    values: [
      { key: "lea", name: "Léa Moreau", detail: null },
      { key: "sam", name: "Sam Roy", detail: null },
    ],
  },
];

const TASK: CostTarget = {
  taskId: "t1",
  orgId: null,
  sessionId: null,
  runId: null,
  seq: null,
  opens: "own",
};

function usd(amount: number | null) {
  return { usd: amount, notKnown: [] };
}

function rowOf(name: string, changes: Partial<CostRow> = {}): CostRow {
  return {
    key: name,
    name,
    detail: null,
    only: { by: "task", in: [name] },
    amount: usd(1),
    previous: null,
    top: null,
    startedAt: null,
    lastActivityAt: null,
    target: null,
    ...changes,
  };
}

function reportOf(
  rows: CostRow[],
  changes: Partial<CostReport> = {},
): CostReport {
  return {
    scope: "me",
    by: "task",
    thenBy: null,
    filters: [],
    total: usd(rows.reduce((sum, { amount }) => sum + (amount.usd ?? 0), 0)),
    previous: usd(0),
    uncounted: { sessions: 0, partly: 0 },
    rows,
    bars: [],
    barSize: "day",
    serverTooOld: false,
    othersAsOf: null,
    countedSince: "2026-01-01T00:00:00.000Z",
    ...changes,
  };
}

const TASKS = [
  rowOf("Rate card export", {
    amount: usd(12.4),
    previous: usd(3),
    lastActivityAt: "2026-12-05T09:00:00.000Z",
    target: TASK,
  }),
  rowOf("Flaky login", {
    amount: usd(3.1),
    target: { ...TASK, taskId: "t2", opens: null },
  }),
];

const FLOWS = [
  rowOf("ship", { amount: usd(9), top: { name: "implement", usd: 6 } }),
  rowOf("fix", { amount: usd(5) }),
];

function Screen({
  space,
  managed,
}: {
  space: CostScope["space"];
  managed: boolean;
}) {
  const [scrollParent, setScrollParent] = useState<HTMLElement | null>(null);
  return (
    <div ref={setScrollParent} data-testid="scroll">
      <CostsTab
        space={space}
        organisation={space.kind === "mine" ? null : "Northwind"}
        managed={managed}
        notSending={null}
        scrollParent={scrollParent}
      />
    </div>
  );
}

function open(
  path = "/insights",
  { space = MINE, managed = false }: Partial<Parameters<typeof Screen>[0]> = {},
) {
  const root = createRootRoute({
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
  const app = createRoute({ getParentRoute: () => root, id: "_app" });
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree: root.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/insights",
          validateSearch: validateInsightsSearch,
          search: { middlewares: insightsSearchMiddlewares },
          component: () => <Screen space={space} managed={managed} />,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId",
          component: () => <p>Task page</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/archived/tasks/$archivedTaskId",
          component: () => <p>Archived task page</p>,
        }),
      ]),
    ]),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  );
  return { router, queryClient, unmount, user: userEvent.setup() };
}

function lastInput(): CostReportInput {
  const input = host.report.mock.lastCall?.[0];
  if (input === undefined) {
    throw new Error("No report was asked for");
  }
  return input;
}

function cellsOf(name: string): string[] {
  return within(screen.getByRole("row", { name: new RegExp(`^${name}`, "u") }))
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
}

beforeEach(() => {
  host.found = ["claude"];
  host.agents.mockReset().mockResolvedValue({ agents: AGENTS });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.useFakeTimers({
    now: new Date(2026, 11, 10, 15),
    toFake: ["Date"],
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function offsetHeight(this: HTMLElement) {
      return this.tagName === "TR" ? 37 : 600;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(900);
  Element.prototype.scrollIntoView = vi.fn<() => void>();
  localStorage.clear();
  host.choices.mockReset().mockResolvedValue({ dimensions: DIMENSIONS });
  host.report.mockReset();
  host.watchChanges.mockReset().mockReturnValue(new Promise(() => undefined));
  answer(reportOf(TASKS));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("asks for the costs of this month, by task, beside those of last month", async () => {
  open();

  expect(await screen.findByText("Rate card export")).toBeInTheDocument();
  expect(lastInput()).toEqual({
    space: MINE,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    range: {
      from: new Date(2026, 11, 1).toISOString(),
      to: new Date(2027, 0, 1).toISOString(),
    },
    previous: {
      from: new Date(2026, 10, 1).toISOString(),
      to: new Date(2026, 11, 1).toISOString(),
    },
    by: "task",
    thenBy: null,
    filters: [],
  });
});

it("leaves the cost changes to the feed of the app, so one change is read once", async () => {
  open();
  await screen.findByText("Rate card export");

  expect(host.watchChanges).not.toHaveBeenCalled();
});

it("shows the total, then each task with its amount, its previous amount and its share", async () => {
  open();
  await screen.findByText("Rate card export");

  expect(screen.getByRole("group", { name: "Total" })).toHaveTextContent(
    "$15.50",
  );
  expect(
    screen.getAllByRole("columnheader").map((head) => head.textContent),
  ).toEqual(["Task", "Last activity", "November", "December so far", "Share"]);
  expect(cellsOf("Rate card export").slice(2)).toEqual([
    "$3.00",
    "$12.40",
    "80%",
  ]);
  expect(cellsOf("Flaky login").slice(2)).toEqual(["–", "$3.10", "20%"]);
});

it.each([
  [
    "an agent that answers small requests",
    { found: ["claude", "codex"], agents: AGENTS },
    "work started outside Verdikt, agents whose cost Verdikt cannot read, paid tools, and the small background requests of Claude",
  ],
  [
    "none that answers them",
    { found: ["codex"], agents: AGENTS },
    "work started outside Verdikt, agents whose cost Verdikt cannot read, and paid tools",
  ],
  [
    "only agents whose cost is read",
    { found: ["claude"], agents: [CLAUDE] },
    "work started outside Verdikt, paid tools, and the small background requests of Claude",
  ],
])(
  "says since when work is counted, and what never is, with %s",
  async (_, { found, agents }, excluded) => {
    host.found = found;
    host.agents.mockResolvedValue({ agents });
    open();

    const since = await screen.findByText(/^Counted since 1 Jan/u);
    await waitFor(() => {
      expect(since).toHaveTextContent(`. Not included: ${excluded}.`);
    });
  },
);

it("opens an archived task from its row, as archived", async () => {
  answer(
    reportOf([rowOf("Put away", { target: { ...TASK, opens: "archived" } })]),
  );
  const { user, router } = open();

  await user.click(await screen.findByRole("link", { name: "Put away" }));

  expect(await screen.findByText("Archived task page")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/archived/tasks/t1");
});

it("opens a task from its row, and links no task it cannot open", async () => {
  const { user, router } = open();
  await screen.findByText("Flaky login");
  expect(
    screen.queryByRole("link", { name: "Flaky login" }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole("link", { name: "Rate card export" }));

  expect(await screen.findByText("Task page")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/tasks/t1");
});

it.each([
  ["Personal", MINE, "Insights· All your work"],
  ["an organisation", NORTHWIND, "Insights· Northwind · Your work"],
])("says whose costs it shows in %s", async (_name, space, title) => {
  open("/insights", { space, managed: true });
  await screen.findByText("Rate card export");

  await waitFor(() => {
    expect(screen.getByRole("banner")).toHaveTextContent(title);
  });
});

it("names the organisation alone once the costs are everyone's", async () => {
  answer(reportOf(TASKS, { scope: "everyone" }));
  open("/insights", { space: NORTHWIND, managed: true });
  await screen.findByText("Rate card export");

  await waitFor(() => {
    expect(screen.getByRole("banner")).toHaveTextContent(
      /^Insights· Northwind$/u,
    );
  });
});

it.each([
  [
    "how old the costs of the others are while the server is away",
    { othersAsOf: "2026-12-05T09:00:00.000Z" },
    /The server is away: what other devices counted is as of /u,
  ],
  [
    "that a server too old to share costs leaves only this device's work",
    { serverTooOld: true },
    /The server is too old to share costs, so only the work of this device is counted\./u,
  ],
])("says %s", async (_name, changes, text) => {
  answer(reportOf(TASKS, changes));
  open("/insights", { space: NORTHWIND, managed: true });

  expect(await screen.findByText(text)).toBeVisible();
});

it("groups by what is chosen, and keeps it in the address", async () => {
  const { user, router } = open();
  await screen.findByText("Rate card export");

  await user.click(screen.getByRole("button", { name: /^Group by/u }));
  await user.click(await screen.findByRole("option", { name: "Model" }));

  await waitFor(() => {
    expect(lastInput().by).toBe("model");
  });
  expect(router.state.location.search).toEqual({ by: "model" });
  expect(
    await screen.findByRole("columnheader", { name: "Model" }),
  ).toBeInTheDocument();
});

it("shows no previous amount beside dates", async () => {
  open("/insights?by=day");

  expect(
    await screen.findByRole("columnheader", { name: "Day" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("columnheader", { name: "November" }),
  ).not.toBeInTheDocument();
});

it("groups by task when the address holds no grouping it knows, nor one it offers", async () => {
  open("/insights?by=member");

  await screen.findByText("Rate card export");
  expect(lastInput().by).toBe("task");
});

it("offers to group by member only where the work of others counts", async () => {
  const { user } = open("/insights", { space: NORTHWIND, managed: true });
  await screen.findByText("Rate card export");

  await user.click(screen.getByRole("button", { name: /^Group by/u }));

  expect(
    screen.queryByRole("button", { name: /^Member/u }),
  ).not.toBeInTheDocument();
  expect(
    await screen.findByRole("option", { name: "Session" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("option", { name: "Member" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("option", { name: "Organization" }),
  ).not.toBeInTheDocument();
});

it("shows fifty rows, then all of them, only those in sight being in the page", async () => {
  answer(
    reportOf(Array.from({ length: 3000 }, (_, at) => rowOf(`Task ${at}`))),
  );
  const { user } = open();
  await screen.findByText("Task 0");
  const scroll = screen.getByTestId("scroll");
  scroll.scrollTop = 1400;
  fireEvent.scroll(scroll);

  await user.click(
    await screen.findByRole("button", { name: "Show 2,950 more" }),
  );

  expect(
    screen.queryByRole("button", { name: /^Show .+ more$/u }),
  ).not.toBeInTheDocument();
  expect(screen.getAllByRole("row").length).toBeLessThan(60);
  expect(screen.getByText("Total")).toBeInTheDocument();
});

it("leaves out the tasks nothing was spent on", async () => {
  answer(
    reportOf([...TASKS, rowOf("Idle", { amount: usd(0), previous: usd(2) })]),
  );
  open();
  await screen.findByText("Rate card export");

  expect(screen.queryByText("Idle")).not.toBeInTheDocument();
});

it("says that nothing was spent in the period", async () => {
  answer(reportOf([]));
  open();

  expect(
    await screen.findByText("No work in this period."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("says that the costs could not be loaded, and tries again", async () => {
  host.report.mockRejectedValueOnce(new Error("no"));
  const { user } = open();

  await user.click(await screen.findByRole("button", { name: "Retry" }));

  expect(await screen.findByText("Rate card export")).toBeInTheDocument();
});

function answer(report: CostReport): void {
  host.report.mockImplementation(({ by, thenBy, filters }) =>
    Promise.resolve({ ...report, by, thenBy, filters }),
  );
}

function answerByLevel(answers: Partial<Record<string, CostRow[]>>) {
  host.report.mockImplementation(({ by, thenBy, filters }) =>
    Promise.resolve(reportOf(answers[by] ?? [], { by, thenBy, filters })),
  );
}

function names(): string[] {
  return screen
    .getAllByRole("row")
    .slice(1, -1)
    .map((row) => within(row).getAllByRole("cell")[0]?.textContent ?? "");
}

it("unfolds a row by the second grouping, then by task, then by work", async () => {
  answerByLevel({
    flow: FLOWS,
    step: [rowOf("implement", { amount: usd(6) })],
    task: [rowOf("Rate card export", { amount: usd(6), target: TASK })],
    work: [rowOf("Session one", { amount: usd(6) })],
  });
  const { user } = open("/insights?by=flow&thenBy=step");

  await user.click(await screen.findByRole("button", { name: "ship" }));
  await user.click(await screen.findByRole("button", { name: "implement" }));
  await user.click(
    await screen.findByRole("button", { name: "Details of Rate card export" }),
  );

  expect(await screen.findByText("Session one")).toBeInTheDocument();
  expect(names()).toEqual([
    "ship",
    "implement",
    "Rate card export",
    "Session one",
    "fix",
  ]);
  expect(lastInput()).toMatchObject({
    by: "work",
    thenBy: null,
    filters: [
      { by: "flow", in: ["ship"] },
      { by: "step", in: ["implement"] },
      { by: "task", in: ["Rate card export"] },
    ],
  });

  await user.click(screen.getByRole("button", { name: "ship" }));
  expect(names()).toEqual(["ship", "fix"]);
});

it("reads what a row holds as soon as the pointer is on it", async () => {
  answerByLevel({ flow: FLOWS });
  const { user } = open("/insights?by=flow&thenBy=step");

  await user.hover(await screen.findByText("ship"));

  await waitFor(() => {
    expect(lastInput()).toMatchObject({
      by: "step",
      filters: [{ by: "flow", in: ["ship"] }],
    });
  });
});

it("chooses the second grouping, and names its costliest value", async () => {
  answerByLevel({ flow: FLOWS });
  const { user, router } = open("/insights?by=flow");
  await screen.findByText("ship");

  await user.click(screen.getByRole("button", { name: /^then/u }));
  expect(
    screen.queryByRole("option", { name: "Flow" }),
  ).not.toBeInTheDocument();
  await user.click(await screen.findByRole("option", { name: "Step" }));

  expect(
    await screen.findByRole("columnheader", { name: "Costliest step" }),
  ).toBeInTheDocument();
  expect(cellsOf("ship")[1]).toBe("implement$6.00");
  expect(router.state.location.search).toEqual({ by: "flow", thenBy: "step" });
});

it("sets the second grouping aside while the first one takes it", async () => {
  const { user, router } = open("/insights?by=flow&thenBy=step");
  await screen.findByText("Rate card export");

  await user.click(screen.getByRole("button", { name: /^Group by/u }));
  await user.click(await screen.findByRole("option", { name: "Step" }));
  await waitFor(() => {
    expect(router.state.location.search).toEqual({ by: "step" });
  });

  await user.click(screen.getByRole("button", { name: /^Group by/u }));
  await user.click(await screen.findByRole("option", { name: "Model" }));
  await waitFor(() => {
    expect(router.state.location.search).toEqual({
      by: "model",
      thenBy: "step",
    });
  });
});

it("opens again with the grouping last chosen in the same space", async () => {
  const { user, unmount } = open();
  await screen.findByText("Rate card export");
  await user.click(screen.getByRole("button", { name: /^Group by/u }));
  await user.click(await screen.findByRole("option", { name: "Model" }));
  await screen.findByRole("columnheader", { name: "Model" });
  unmount();

  const inNorthwind = open("/insights", { space: NORTHWIND });
  expect(
    await screen.findByRole("columnheader", { name: "Task" }),
  ).toBeInTheDocument();
  inNorthwind.unmount();

  open();
  expect(
    await screen.findByRole("columnheader", { name: "Model" }),
  ).toBeInTheDocument();
});

it("sorts by the header clicked, then the other way round", async () => {
  const { user, router } = open();
  await screen.findByText("Rate card export");

  await user.click(screen.getByRole("button", { name: "Task" }));
  await waitFor(() => {
    expect(names()).toEqual(["Flaky login", "Rate card export"]);
  });
  expect(screen.getByRole("columnheader", { name: "Task" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );

  await user.click(screen.getByRole("button", { name: "Task" }));
  await waitFor(() => {
    expect(names()).toEqual(["Rate card export", "Flaky login"]);
  });
  expect(router.state.location.search).toEqual({
    by: "task",
    sort: "name",
    dir: "desc",
  });
});

it("moves in the table with the arrows, and unfolds with them", async () => {
  answerByLevel({ flow: FLOWS, task: TASKS });
  const { user } = open("/insights?by=flow");
  await user.click(await screen.findByRole("button", { name: "ship" }));
  await screen.findByText("Flaky login");

  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("link", { name: "Rate card export" })).toHaveFocus();
  await user.keyboard("{End}");
  expect(screen.getByRole("button", { name: "fix" })).toHaveFocus();
  await user.keyboard("{Home}{ArrowLeft}");
  expect(screen.getByRole("button", { name: "ship" })).toHaveFocus();
  expect(names()).toEqual(["ship", "fix"]);
});

it("keeps the rows open after a task is opened and left", async () => {
  answerByLevel({ flow: FLOWS, task: TASKS });
  const { user, router } = open("/insights?by=flow");
  await user.click(await screen.findByRole("button", { name: "ship" }));

  await user.click(
    await screen.findByRole("link", { name: "Rate card export" }),
  );
  await screen.findByText("Task page");
  act(() => {
    router.history.back();
  });

  expect(await screen.findByText("Rate card export")).toBeInTheDocument();
  expect(names()).toEqual(["ship", "Rate card export", "Flaky login", "fix"]);
});

it("keeps the rows shown under an open one while the next ones load", async () => {
  answerByLevel({ flow: FLOWS, task: TASKS });
  const { user, queryClient } = open("/insights?by=flow&thenBy=task");
  await user.click(await screen.findByRole("button", { name: "ship" }));
  await screen.findByText("Flaky login");

  host.report.mockImplementation(({ by, thenBy, filters }) =>
    by === "flow"
      ? Promise.resolve(reportOf(FLOWS, { by, thenBy, filters }))
      : new Promise(() => undefined),
  );
  queryClient.removeQueries({ type: "inactive" });
  await user.click(screen.getByRole("button", { name: /^then/u }));
  await user.click(await screen.findByRole("option", { name: "Model" }));
  await screen.findByRole("columnheader", { name: "Costliest model" });

  expect(names()).toEqual(["ship", "Rate card export", "Flaky login", "fix"]);
});

it("draws a bar for each day of the period, and shows the day clicked", async () => {
  answer(reportOf(TASKS, { bars: DECEMBER_BARS }));
  const { user, router } = open();
  const bars = await screen.findByRole("list", { name: "Cost by day" });
  expect(within(bars).getAllByRole("listitem")).toHaveLength(31);

  await user.click(within(bars).getByRole("button", { name: "1 Dec: $0.00" }));
  expect(router.state.location.search).toEqual({});

  await user.click(within(bars).getByRole("button", { name: "4 Dec: $11.50" }));

  await waitFor(() => {
    expect(lastInput().range).toEqual({
      from: new Date(2026, 11, 4).toISOString(),
      to: new Date(2026, 11, 5).toISOString(),
    });
  });
  expect(router.state.location.search).toEqual({
    by: "task",
    date: "custom",
    from: "2026-12-04",
    to: "2026-12-04",
  });
});

it("moves along the bars with the arrows, from the last day spent on", async () => {
  answer(reportOf(TASKS, { bars: DECEMBER_BARS }));
  const { user } = open();
  const bars = await screen.findByRole("list", { name: "Cost by day" });
  const last = within(bars).getByRole("button", { name: "4 Dec: $11.50" });
  expect(last).toHaveAttribute("tabindex", "0");

  act(() => {
    last.focus();
  });
  await user.keyboard("{ArrowLeft}{ArrowLeft}");

  expect(
    within(bars).getByRole("button", { name: "2 Dec: $4.00" }),
  ).toHaveFocus();
});

it("goes to the period before, and not past today", async () => {
  const { user, router } = open();
  await screen.findByText("Rate card export");
  expect(screen.getByRole("button", { name: "Period after" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "Period before" }));

  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({ date: "last-month" });
  });
  expect(
    await screen.findByRole("columnheader", { name: "October" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Period after" })).toBeEnabled();
});

it("chooses a period by its name", async () => {
  const { user } = open();
  await screen.findByText("Rate card export");

  await user.click(screen.getByRole("button", { name: /^Date/u }));
  await user.click(await screen.findByRole("button", { name: "Last 7 days" }));

  await waitFor(() => {
    expect(lastInput().range.from).toBe(new Date(2026, 11, 4).toISOString());
  });
});

it("chooses two days in the calendar, or types them", async () => {
  const { user, router } = open();
  await screen.findByText("Rate card export");
  await user.click(screen.getByRole("button", { name: /^Date/u }));

  await user.click(
    await screen.findByRole("button", { name: / 3 December 2026$/u }),
  );
  await user.click(screen.getByRole("button", { name: / 8 December 2026$/u }));
  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      date: "custom",
      from: "2026-12-03",
      to: "2026-12-08",
    });
  });

  await user.click(screen.getByRole("button", { name: /^Date/u }));
  const from = await screen.findByRole("textbox", { name: "From" });
  await user.clear(from);
  await user.type(from, "someday{Enter}");
  expect(from).toBeInvalid();
  await user.clear(from);
  await user.type(from, "1 dec{Enter}");
  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({ from: "2026-12-01" });
  });
});

it("keeps only what a filter holds, then without it", async () => {
  const { user, router } = open();
  await screen.findByText("Rate card export");

  await user.click(screen.getByRole("button", { name: "Filter" }));
  await user.click(await screen.findByRole("option", { name: "Flow" }));
  await user.click(await screen.findByRole("option", { name: "ship" }));
  await waitFor(() => {
    expect(lastInput().filters).toEqual([{ by: "flow", in: ["ship"] }]);
  });
  expect(router.state.location.search).toMatchObject({
    where: [{ by: "flow", in: ["ship"] }],
  });

  await user.keyboard("{Escape}");
  await user.click(
    await screen.findByRole("button", { name: "Remove the filter Flow ship" }),
  );
  await waitFor(() => {
    expect(lastInput().filters).toEqual([]);
  });
  expect(screen.getByRole("button", { name: "Filter" })).toHaveFocus();
});

it("clears the filters nothing matches", async () => {
  answer(reportOf([]));
  const { user, router } = open(
    `/insights?where=${JSON.stringify([{ by: "flow", in: ["gone"] }])}`,
  );
  await screen.findByText("No work matches these filters.");

  await user.click(screen.getByRole("button", { name: "Clear filters" }));

  expect(
    await screen.findByText("No work in this period."),
  ).toBeInTheDocument();
  expect(router.state.location.search).toEqual({ by: "task" });
});

it("shows only one row with its arrow, unfolded", async () => {
  answerByLevel({
    flow: [rowOf("ship", { only: { by: "flow", in: ["ship"] } })],
    task: TASKS,
  });
  const { user, router } = open("/insights?by=flow&thenBy=step");
  await screen.findByText("ship");

  await user.click(screen.getByRole("button", { name: "Show only ship" }));

  expect(await screen.findByText("Rate card export")).toBeInTheDocument();
  expect(router.state.location.search).toEqual({
    by: "flow",
    where: [{ by: "flow", in: ["ship"] }],
  });
  expect(screen.getByRole("list", { name: "Filters" })).toHaveTextContent(
    "Flowship",
  );
});

it("offers in the menu of a row to open its task and to show only this", async () => {
  const { user } = open();
  await user.pointer({
    keys: "[MouseRight]",
    target: await screen.findByText("Rate card export"),
  });

  expect(
    (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
  ).toEqual(["Open task", "Show only this"]);
  await user.click(screen.getByRole("menuitem", { name: "Open task" }));
  expect(await screen.findByText("Task page")).toBeInTheDocument();
});

it("says which work the total misses, and why", async () => {
  const missing = {
    reason: "file-gone" as const,
    sessions: 1,
    taskId: "t1",
    taskTitle: "Rate card export",
    agent: "claude",
    model: null,
  };
  answer(
    reportOf(TASKS, {
      total: { usd: 15.5, notKnown: [missing] },
      uncounted: { sessions: 1, partly: 0 },
    }),
  );
  const { user } = open();

  await user.click(
    await screen.findByRole("button", {
      name: "1 session is missing from the total",
    }),
  );

  expect(await screen.findByRole("dialog")).toHaveTextContent(
    /^Rate card export.+/u,
  );
  expect(
    within(screen.getByRole("dialog")).getByTitle("Rate card export"),
  ).toHaveClass("truncate");
});

it("shows the work of one member, who stays in the list", async () => {
  answer(reportOf(TASKS, { scope: "everyone" }));
  const { user } = open("/insights", { space: NORTHWIND, managed: true });
  await screen.findByText("Rate card export");

  await user.click(screen.getByRole("button", { name: /^Member/u }));
  await user.click(
    await screen.findByRole("menuitemradio", { name: "Sam Roy" }),
  );

  await waitFor(() => {
    expect(lastInput().filters).toEqual([{ by: "member", in: ["sam"] }]);
  });
  expect(
    screen.queryByRole("list", { name: "Filters" }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^Member/u }));
  expect(
    await screen.findByRole("menuitemradio", { name: "Sam Roy" }),
  ).toBeChecked();
  await user.click(screen.getByRole("menuitemradio", { name: "Everyone" }));
  await waitFor(() => {
    expect(lastInput().filters).toEqual([]);
  });
});

it("shows the grouping and the filters under the name a label has now", async () => {
  host.report.mockResolvedValue(
    reportOf([rowOf("Nova", { key: "nova" })], {
      by: "label:customer",
      filters: [{ by: "label:customer", in: ["nova"] }],
    }),
  );
  open("/insights?by=label:client");
  await screen.findByRole("columnheader", { name: "Customer" });

  expect(screen.getByRole("button", { name: /^Group by/u })).toHaveTextContent(
    "Customer",
  );
  expect(screen.getByRole("list", { name: "Filters" })).toHaveTextContent(
    "Customernova",
  );
});

it.each([
  ["an owner or an admin", NORTHWIND, true, true],
  ["a member", NORTHWIND, false, false],
  ["someone alone in Personal", MINE, false, true],
])(
  "offers %s to rename a label only when they may",
  async (_who, space, managed, offered) => {
    answerByLevel({ "label:client": [rowOf("Acme", { key: "acme" })] });
    const { user } = open("/insights?by=label:client", { space, managed });
    await user.pointer({
      keys: "[MouseRight]",
      target: await screen.findByText("Acme"),
    });

    expect(
      (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
    ).toEqual([
      "Show only this",
      ...(offered ? ["Rename…", "Remove everywhere…"] : []),
    ]);
  },
);

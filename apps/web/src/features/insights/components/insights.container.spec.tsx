import { ORPCError } from "@orpc/client";
import type {
  CostScope,
  InsightsComments,
  InsightsConversations,
  InsightsFiltersInput,
  InsightsFrictions,
  InsightsFrictionsInput,
  InsightsLoad,
  InsightsOverview,
  InsightsSkills,
  InsightsSkillsInput,
  InsightsStorage,
  InsightsStorageInput,
  InsightsStorageLimitsInput,
  InsightsStoragePolicyInput,
  InsightsStoredKind,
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
import { beforeEach, expect, it, vi } from "vitest";

import { seedCurrentConnection } from "~/__tests__/current-connection";
import {
  ManualResizeObserver,
  NoResizeObserver,
  resizeObserved,
} from "~/__tests__/jsdom-stubs";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { InsightsContainer } from "~/features/insights/insights.container";
import { orpc } from "~/lib/host";
import {
  insightsSearchMiddlewares,
  validateInsightsSearch,
} from "~/lib/insights-search";

type Connection = NonNullable<Parameters<typeof seedCurrentConnection>[1]>;

type CostsOf = { space: CostScope["space"]; managed: boolean };

const host = vi.hoisted(() => ({
  filters: vi.fn<(input: unknown) => Promise<unknown>>(),
  frictions: vi.fn<(input: InsightsFrictionsInput) => Promise<unknown>>(),
  conversations: vi.fn<(input: InsightsFiltersInput) => Promise<unknown>>(),
  comments: vi.fn<(input: InsightsFiltersInput) => Promise<unknown>>(),
  skills: vi.fn<(input: InsightsSkillsInput) => Promise<unknown>>(),
  overview: vi.fn<(input: InsightsFiltersInput) => Promise<unknown>>(),
  load: vi.fn<(input: InsightsFiltersInput) => Promise<unknown>>(),
  storage: vi.fn<(input: InsightsStorageInput) => Promise<unknown>>(),
  preview: vi.fn<(input: InsightsStorageLimitsInput) => Promise<unknown>>(),
  setPolicy: vi.fn<(input: InsightsStoragePolicyInput) => Promise<unknown>>(),
  saveRefused: vi.fn<() => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    insights: {
      filters: host.filters as never,
      frictions: host.frictions as never,
      conversations: host.conversations as never,
      comments: host.comments as never,
      skills: host.skills as never,
      overview: host.overview as never,
      load: host.load as never,
      storage: host.storage as never,
      previewStoragePolicy: host.preview as never,
      setStoragePolicy: host.setPolicy as never,
    },
  });
});

vi.mock("~/lib/notify", async (original) => ({
  ...(await original<object>()),
  notifySaveRefused: host.saveRefused,
}));

vi.mock("~/features/insights/components/costs/costs-tab", () => ({
  CostsTab: ({ space, managed }: CostsOf) => (
    <p>
      Costs of {space.kind === "mine" ? "mine" : space.orgId}
      {managed ? ", managed" : ""}
    </p>
  ),
}));

const NORTHWIND: Connection = {
  orgId: NORTHWIND_ID,
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "admin", name: "Alex Martin" },
  link: "reachable",
  incompatibility: null,
  copiesConversations: true,
  deletesConversations: true,
  membersReadInsights: true,
};

const AS_MEMBER: Connection = {
  ...NORTHWIND,
  account: { ...NORTHWIND.account, role: "member" },
  membersReadInsights: true,
};

const LEA = "0193f5a0-7c1e-7a00-8000-0000000000a1";

const GONE = "0193f5a0-7c1e-7a00-8000-0000000000a2";

const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

const FRICTIONS: InsightsFrictions = {
  total: 2,
  rows: [
    {
      id: "f1",
      sentence: "The `pnpm check` gate takes nine minutes.",
      taskTitle: "Rate card export",
      repo: "platform",
      memberId: LEA,
      memberName: "Léa Moreau",
      at: YESTERDAY,
    },
    {
      id: "f2",
      sentence: "No doc says how to seed the database.",
      taskTitle: null,
      repo: "widget",
      memberId: GONE,
      memberName: null,
      at: YESTERDAY,
    },
  ],
};

const CONVERSATIONS: InsightsConversations = {
  conversations: 26,
  tasks: 12,
  storedBytes: 1_024_000_000,
  averageBytes: 39_384_615,
  byMember: [
    {
      memberId: LEA,
      name: "Léa Moreau",
      conversations: 20,
      tasks: 9,
      bytes: 900_000_000,
    },
    {
      memberId: GONE,
      name: null,
      conversations: 6,
      tasks: 3,
      bytes: 124_000_000,
    },
  ],
  byRepo: [
    { repo: "platform", conversations: 25, tasks: 11, bytes: 1_023_000_000 },
    { repo: null, conversations: 1, tasks: 1, bytes: 1_000_000 },
  ],
};

const COMMENTS: InsightsComments = {
  threads: 26,
  previousThreads: 38,
  comments: 64,
  open: 7,
  documents: 2,
  byMember: [
    { memberId: LEA, name: "Léa Moreau", threads: 20, comments: 64 },
    { memberId: GONE, name: null, threads: 6, comments: 0 },
  ],
  byDocument: [
    {
      taskId: "t1",
      taskTitle: "Rate card export",
      path: ".verdikt/tasks/rate-card/plan.md",
      repo: "platform",
      threads: 24,
      open: 7,
      lastAt: YESTERDAY,
    },
    {
      taskId: "t2",
      taskTitle: "Widget",
      path: "README.md",
      repo: "widget",
      threads: 2,
      open: 0,
      lastAt: YESTERDAY,
    },
  ],
};

const SKILLS: InsightsSkills = {
  skills: [
    {
      skill: "acme:review",
      level: "org",
      uses: 1200,
      members: 6,
      byPerson: 1000,
      byFlow: 150,
      byAgent: 50,
    },
    {
      skill: "tdd",
      level: "repo",
      uses: 100,
      members: 2,
      byPerson: 42,
      byFlow: 36,
      byAgent: 22,
    },
  ],
  flows: [
    { flow: "acme:feature", steps: 4, starts: 3, members: 2, reachedLast: 2 },
    { flow: "fix", steps: null, starts: 1, members: 1, reachedLast: 0 },
  ],
};

const OVERVIEW: InsightsOverview = {
  tiles: {
    skillUses: { current: 1300, previous: 1000 },
    flowStarts: { current: 4, previous: 0 },
    frictions: { current: 14, previous: 16 },
    conversations: { current: 0, previous: 3 },
    comments: { current: 5, previous: 5 },
  },
  perDay: [
    { day: "2026-11-07", uses: 1 },
    { day: "2026-11-08", uses: 0 },
    { day: "2026-11-09", uses: 31 },
  ],
  topSkills: [
    { skill: "acme:review", level: "org", uses: 1200 },
    { skill: "tdd", level: "repo", uses: 100 },
  ],
  latestFrictions: FRICTIONS.rows,
  stored: {
    bytes: 41_800_000_000,
    disk: { total: 200_000_000_000, free: 158_200_000_000 },
  },
};

const POLICY = { keep: true, maxAgeDays: null, maxBytes: null, revision: 1 };

const KEPT = { percent: null, runningOut: false, policy: POLICY };

const STORAGE: InsightsStorage = {
  total: 41_800_000_000,
  disk: { total: 200_000_000_000, free: 158_200_000_000 },
  perMonth: 13_600_000_000,
  curve: [
    { day: "2026-11-07", bytes: 28_000_000_000 },
    { day: "2026-11-08", bytes: 30_000_000_000 },
    { day: "2026-12-05", bytes: 41_800_000_000 },
  ],
  kinds: [
    { ...KEPT, kind: "comments", bytes: 215_000_000, count: 9 },
    { ...KEPT, kind: "conversations", bytes: 38_400_000_000, count: 4 },
    { ...KEPT, kind: "load", bytes: 0, count: 0 },
    { ...KEPT, kind: "later-kind", bytes: 92_000_000, count: 1 },
  ],
};

const FRICTIONS_TAB = "/insights?tab=frictions";

const FILTERS: InsightsFiltersInput = {
  orgId: NORTHWIND_ID,
  period: "30d",
  repo: null,
  member: null,
};

const EVERYTHING: InsightsFrictionsInput = {
  orgId: NORTHWIND_ID,
  period: "30d",
  repo: null,
  member: null,
  search: "",
};

const NO_LOAD = {
  tasks: [],
  repos: [],
  byVersion: [],
  byCommit: [],
  flowConversations: [],
  toolConversations: [],
};

const LOAD: InsightsLoad = {
  sharing: [
    {
      memberId: LEA,
      name: "Léa Moreau",
      state: "shares",
      lastHour: YESTERDAY,
    },
    {
      memberId: "m2",
      name: "Sam Roy",
      state: "does-not-share",
      lastHour: null,
    },
    { memberId: "m3", name: "Ana Díaz", state: "unknown", lastHour: null },
  ],
  tasks: [
    {
      taskId: "t1",
      title: "Rate card export",
      repo: "platform",
      cpuMedian: 180.4,
      cpuPeak: 410,
      memoryPeak: 3_400_000_000,
    },
    {
      taskId: "t2",
      title: "Flaky login",
      repo: "widget",
      cpuMedian: 0,
      cpuPeak: 12,
      memoryPeak: 210_000_000,
    },
  ],
  repos: [
    {
      repo: "platform",
      cpuMedian: 95,
      cpuPeak: 410,
      memoryPeak: 3_400_000_000,
    },
  ],
  byVersion: [
    {
      version: "0.6.0",
      hours: 1,
      cpuMedian: 80,
      cpuPeak: 300,
      memoryPeak: 2_000_000_000,
    },
    {
      version: "0.5.0",
      hours: 1_200,
      cpuMedian: 160,
      cpuPeak: 410,
      memoryPeak: 3_400_000_000,
    },
  ],
  byCommit: [
    {
      commit: "1f0c9e7d55aa81b2",
      hours: 4,
      cpuMedian: 180.4,
      cpuPeak: 410,
      memoryPeak: 3_400_000_000,
      lastSeenAt: YESTERDAY,
    },
  ],
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
  host.filters.mockReset();
  host.frictions.mockReset();
  host.conversations.mockReset();
  host.comments.mockReset();
  host.skills.mockReset();
  host.overview.mockReset();
  host.load.mockReset();
  host.storage.mockReset();
  host.preview.mockReset();
  host.setPolicy.mockReset();
  host.saveRefused.mockReset();
  host.filters.mockResolvedValue({
    members: [{ id: LEA, name: "Léa Moreau" }],
    repos: ["platform", "widget"],
  });
  host.frictions.mockResolvedValue(FRICTIONS);
  host.conversations.mockResolvedValue(CONVERSATIONS);
  host.comments.mockResolvedValue(COMMENTS);
  host.skills.mockResolvedValue(SKILLS);
  host.overview.mockResolvedValue(OVERVIEW);
  host.load.mockResolvedValue(LOAD);
  host.storage.mockResolvedValue(STORAGE);
});

function open(
  connection: Connection | null | "unknown" = NORTHWIND,
  at = FRICTIONS_TAB,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (connection !== "unknown") seedCurrentConnection(queryClient, connection);
  const root = createRootRoute({
    component: () => (
      <HeaderSlotProvider>
        <header>
          <HeaderSlot name="title" />
          <HeaderSlot name="actions" />
        </header>
        <Outlet />
      </HeaderSlotProvider>
    ),
  });
  const app = createRoute({ getParentRoute: () => root, id: "_app" });
  const home = createRoute({
    getParentRoute: () => app,
    path: "/",
    component: () => <p>Home page</p>,
  });
  const insights = createRoute({
    getParentRoute: () => app,
    path: "/insights",
    validateSearch: validateInsightsSearch,
    search: { middlewares: insightsSearchMiddlewares },
    component: InsightsContainer,
  });
  const router = createRouter({
    routeTree: root.addChildren([app.addChildren([home, insights])]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router as never} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return { router, view, queryClient };
}

async function choose(filter: RegExp | string, option: string): Promise<void> {
  const user = userEvent.setup();
  const trigger = await screen.findByRole("combobox", { name: filter });
  trigger.focus();
  await user.keyboard("{Enter}");
  await user.click(await screen.findByRole("option", { name: option }));
}

it("lists every friction, its task, its repo, its member and when it was reported", async () => {
  open();

  expect(await screen.findByText("2 frictions")).toBeInTheDocument();
  expect(screen.getByText("pnpm check").tagName).toBe("CODE");
  expect(screen.getByText("Rate card export")).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Léa Moreau" })).toBeInTheDocument();
  expect(
    screen.getByRole("cell", { name: "Former member" }),
  ).toBeInTheDocument();
  expect(screen.getAllByText("yesterday")).toHaveLength(2);
  expect(screen.getByText("Every report, newest first")).toBeInTheDocument();
  expect(host.frictions).toHaveBeenCalledExactlyOnceWith(EVERYTHING);
});

it("says whose insights they are and who can read them", async () => {
  open();

  const header = await screen.findByRole("banner");
  await waitFor(() => {
    expect(header).toHaveTextContent(
      "Insights· NorthwindOwners and admins only",
    );
  });
});

it("scrolls the open tab into view on arrival, when it changes and when the strip is resized", async () => {
  vi.stubGlobal("ResizeObserver", ManualResizeObserver);
  const scrolled: (string | null)[] = [];
  HTMLElement.prototype.scrollIntoView = function scrollIntoView(
    this: HTMLElement,
  ) {
    scrolled.push(this.textContent);
  };
  open(NORTHWIND, "/insights?tab=storage");
  await waitFor(() => {
    expect(scrolled).toEqual(["Storage"]);
  });

  await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
  await waitFor(() => {
    expect(scrolled).toEqual(["Storage", "Overview"]);
  });

  act(() => {
    resizeObserved();
  });
  expect(new Set(scrolled.slice(2))).toEqual(new Set(["Overview"]));
});

it("says when only the most recent frictions are listed", async () => {
  host.frictions.mockResolvedValue({ ...FRICTIONS, total: 1234 });
  open();

  expect(await screen.findByText("1,234 frictions")).toBeInTheDocument();
  expect(
    screen.getByText("The 2 most recent, newest first"),
  ).toBeInTheDocument();
});

it("counts a single friction in the singular", async () => {
  host.frictions.mockResolvedValue({
    total: 1,
    rows: FRICTIONS.rows.slice(0, 1),
  });
  open();

  expect(await screen.findByText("1 friction")).toBeInTheDocument();
});

it("shows it is loading until the frictions are there", async () => {
  host.frictions.mockReturnValue(new Promise(() => undefined));
  open();

  expect(await screen.findByRole("status")).toHaveTextContent("Loading");
});

it("shows it is loading until it knows the server", async () => {
  open("unknown");

  expect(await screen.findByRole("status")).toHaveTextContent("Loading");
});

it.each([
  ["/insights?tab=frictions", "No frictions yet"],
  ["/insights?tab=frictions&repo=widget", "No friction matches"],
  [`/insights?tab=frictions&member=${LEA}`, "No friction matches"],
  ["/insights?tab=frictions&search=seed", "No friction matches"],
])("says %s is empty with: %s", async (at, title) => {
  host.frictions.mockResolvedValue({ total: 0, rows: [] });
  open(NORTHWIND, at);

  expect(await screen.findByText(title)).toBeInTheDocument();
});

it("reads the filters of the address", async () => {
  open(
    NORTHWIND,
    `/insights?tab=frictions&period=7d&repo=widget&member=${LEA}&search=seed`,
  );

  await waitFor(() => {
    expect(host.frictions).toHaveBeenCalledWith({
      ...EVERYTHING,
      period: "7d",
      repo: "widget",
      member: LEA,
      search: "seed",
    });
  });
  expect(
    await screen.findByRole("combobox", { name: "Member Léa Moreau" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("combobox", { name: "Repo widget" }),
  ).toBeInTheDocument();
});

it("ignores what the address holds that is no filter", async () => {
  open(
    NORTHWIND,
    "/insights?tab=frictions&period=2d&level=nothing&caller=12&repo=&search=12",
  );

  expect(await screen.findByText("2 frictions")).toBeInTheDocument();
  expect(host.frictions).toHaveBeenCalledExactlyOnceWith(EVERYTHING);
});

it("cuts the search of the address to what the server takes", async () => {
  open(NORTHWIND, `/insights?tab=frictions&search=${"a".repeat(201)}`);

  expect(await screen.findByText("2 frictions")).toBeInTheDocument();
  expect(host.frictions).toHaveBeenCalledExactlyOnceWith({
    ...EVERYTHING,
    search: "a".repeat(200),
  });
});

it.each([
  [/^Period/, "Last 7 days", { period: "7d" }],
  [/^Repo/, "widget", { repo: "widget" }],
  [/^Member/, "Léa Moreau", { member: LEA }],
])("keeps the chosen %s in the address", async (filter, option, kept) => {
  const { router } = open();
  await screen.findByText("2 frictions");

  await choose(filter, option);

  await waitFor(() => {
    expect(router.state.location.search).toEqual({
      tab: "frictions",
      ...kept,
    });
  });
  await waitFor(() => {
    expect(host.frictions).toHaveBeenLastCalledWith({ ...EVERYTHING, ...kept });
  });
});

it("goes back to all repos", async () => {
  const { router } = open(NORTHWIND, "/insights?tab=frictions&repo=widget");
  await screen.findByText("2 frictions");

  await choose(/^Repo/, "All");

  await waitFor(() => {
    expect(router.state.location.search).toEqual({ tab: "frictions" });
  });
});

it("names a member of the address the organisation no longer has a former member", async () => {
  open(NORTHWIND, `/insights?tab=frictions&member=${GONE}`);

  expect(
    await screen.findByRole("combobox", { name: "Member Former member" }),
  ).toBeInTheDocument();
});

it("searches once the typing settles, and clears with Escape or the button", async () => {
  const { router } = open();
  await screen.findByText("2 frictions");
  const field = screen.getByRole("textbox", { name: "Search frictions" });

  fireEvent.change(field, { target: { value: "s" } });
  fireEvent.change(field, { target: { value: "seed" } });

  await waitFor(() => {
    expect(host.frictions).toHaveBeenLastCalledWith({
      ...EVERYTHING,
      search: "seed",
    });
  });
  expect(host.frictions).toHaveBeenCalledTimes(2);
  expect(router.state.location.search).toEqual({
    tab: "frictions",
    search: "seed",
  });

  fireEvent.keyDown(field, { key: "Escape" });
  await waitFor(() => {
    expect(field).toHaveValue("");
  });

  fireEvent.change(field, { target: { value: "gate" } });
  fireEvent.click(
    await screen.findByRole("button", { name: "Clear the search" }),
  );
  await waitFor(() => {
    expect(router.state.location.search).toEqual({ tab: "frictions" });
  });
});

it("keeps the frictions on screen while the next ones load", async () => {
  open();
  await screen.findByText("2 frictions");
  host.frictions.mockReturnValue(new Promise(() => undefined));

  await choose(/^Period/, "Last year");

  expect(screen.getByText("2 frictions")).toBeInTheDocument();
});

it.each([
  ["Personal", null, "Costs of mine"],
  [
    "an organisation whose server gives a member no part of their own",
    { ...AS_MEMBER, membersReadInsights: false },
    `Costs of ${NORTHWIND_ID}`,
  ],
])(
  "shows the costs alone in %s, whatever the tab, and asks the server nothing",
  async (_space, connection, costs) => {
    open(connection, "/insights?tab=storage");

    expect(await screen.findByText(costs)).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(host.filters).not.toHaveBeenCalled();
    expect(host.storage).not.toHaveBeenCalled();
  },
);

it("gives a member every tab but the storage, on their own work", async () => {
  open(AS_MEMBER);

  expect(await screen.findByText("2 frictions")).toBeInTheDocument();
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Costs",
    "Overview",
    "Skills & flows",
    "Frictions",
    "Conversations",
    "Comments",
    "Load",
  ]);
  expect(screen.getByRole("banner")).toHaveTextContent(
    /^Insights· Northwind · Your work$/u,
  );
  expect(
    screen.queryByRole("combobox", { name: /^Member/u }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("columnheader", { name: "Member" }),
  ).not.toBeInTheDocument();
});

it("opens a member on their costs when the address asks for the storage", async () => {
  open(AS_MEMBER, "/insights?tab=storage");

  expect(await screen.findByText(`Costs of ${NORTHWIND_ID}`)).toBeVisible();
  expect(host.storage).not.toHaveBeenCalled();
});

it.each([
  ["conversations", "By member"],
  ["comments", "By member"],
  ["load", "Who shares"],
])("leaves the members out of the %s of a member", async (tab, members) => {
  open(AS_MEMBER, `/insights?tab=${tab}`);

  await waitFor(() => {
    expect(screen.getAllByRole("table").length).toBeGreaterThan(0);
  });
  expect(screen.queryByText(members)).not.toBeInTheDocument();
});

it("opens on the costs of the organisation, and asks the server nothing", async () => {
  open(NORTHWIND, "/insights");

  expect(
    await screen.findByText(`Costs of ${NORTHWIND_ID}, managed`),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Costs",
    "Overview",
    "Skills & flows",
    "Frictions",
    "Conversations",
    "Comments",
    "Load",
    "Storage",
  ]);
  expect(host.filters).not.toHaveBeenCalled();
});

it("keeps the costs while the app and the server cannot work together", async () => {
  open(
    {
      ...NORTHWIND,
      incompatibility: {
        outdated: "server",
        version: "0.0.9",
        neededVersion: "0.1.0",
      },
    },
    "/insights",
  );

  expect(await screen.findByText(/^Costs of/u)).toBeInTheDocument();
  expect(screen.queryByText("Insights are paused")).not.toBeInTheDocument();
});

it("is paused while the app and the server cannot work together", async () => {
  open({
    ...NORTHWIND,
    incompatibility: {
      outdated: "server",
      version: "0.0.9",
      neededVersion: "0.1.0",
    },
  });

  expect(await screen.findByText("Insights are paused")).toBeInTheDocument();
  expect(host.frictions).not.toHaveBeenCalled();
});

it.each([
  ["SERVER.NOT_ALLOWED", "Ask an owner or an admin"],
  ["SERVER.TOO_OLD", "An admin has to update it"],
])("says %s under the tabs", async (code, text) => {
  host.filters.mockRejectedValue(new ORPCError(code));
  open();

  expect(await screen.findByText(new RegExp(text, "u"))).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Costs" })).toBeInTheDocument();
  expect(screen.queryByText("2 frictions")).not.toBeInTheDocument();
});

it("replaces the frictions it showed once the server refuses them", async () => {
  const { queryClient } = open();
  await screen.findByText("2 frictions");
  host.frictions.mockRejectedValue(new ORPCError("SERVER.NOT_ALLOWED"));

  await queryClient.invalidateQueries({ queryKey: orpc.insights.key() });

  expect(
    await screen.findByText(/Ask an owner or an admin/u),
  ).toBeInTheDocument();
  expect(screen.queryByText("2 frictions")).not.toBeInTheDocument();
});

it.each([
  ["filters", "SERVER.UNREACHABLE", "Can't reach verdikt.northwind.dev."],
  ["frictions", "SERVER.UNREACHABLE", "Can't reach verdikt.northwind.dev."],
  ["frictions", "UNEXPECTED", "Insights could not be loaded."],
] as const)(
  "tries again after the %s failed with %s",
  async (call, code, text) => {
    host[call].mockRejectedValueOnce(new ORPCError(code));
    open();

    expect(await screen.findByText(text)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("2 frictions")).toBeInTheDocument();
  },
);

function rowsOf(table: HTMLElement): (string | null)[][] {
  return within(table)
    .getAllByRole("row")
    .map((row) =>
      [...row.querySelectorAll("th, td")].map((cell) => cell.textContent),
    );
}

it("shows the figures of the conversations, by member and by repo", async () => {
  open(NORTHWIND, "/insights?tab=conversations");

  expect(
    await screen.findByRole("group", { name: "Conversations" }),
  ).toHaveTextContent("Conversations26one per session");
  expect(screen.getByRole("group", { name: "Tasks" })).toHaveTextContent(
    "Tasks122.2 conversations per task",
  );
  expect(
    screen.getByRole("group", { name: "Copied to the server" }),
  ).toHaveTextContent("1 GB");
  expect(screen.getByRole("group", { name: "Average size" })).toHaveTextContent(
    "39 MB",
  );
  expect(screen.getAllByRole("table").map(rowsOf)).toEqual([
    [
      ["Member", "Conversations", "Tasks", "Size"],
      ["LLéa Moreau9 tasks", "20", "9", "900 MB"],
      ["FFormer member3 tasks", "6", "3", "124 MB"],
    ],
    [
      ["Repo", "Conversations", "Tasks", "Size"],
      ["platform11 tasks", "25", "11", "1 GB"],
      ["Unknown repo1 task", "1", "1", "1 MB"],
    ],
  ]);
  expect(host.conversations).toHaveBeenCalledExactlyOnceWith(FILTERS);
  expect(
    screen.queryByRole("textbox", { name: "Search frictions" }),
  ).not.toBeInTheDocument();
});

it("says one conversation per task in the singular, and nothing without a task", async () => {
  host.conversations.mockResolvedValue({
    ...CONVERSATIONS,
    conversations: 12,
  });
  open(NORTHWIND, "/insights?tab=conversations");

  expect(
    await screen.findByText("1 conversation per task"),
  ).toBeInTheDocument();

  host.conversations.mockResolvedValue({
    ...CONVERSATIONS,
    tasks: 0,
    flowConversations: [],
    toolConversations: [],
  });
  await choose(/^Period/, "Last year");

  await waitFor(() => {
    expect(screen.queryByText(/per task/u)).not.toBeInTheDocument();
  });
});

it("shows the comments, by member and by document", async () => {
  open(NORTHWIND, "/insights?tab=comments");

  expect(
    await screen.findByRole("group", { name: "Comment threads" }),
  ).toHaveTextContent("26−32% vs previous period");
  expect(screen.getByRole("group", { name: "Comments" })).toHaveTextContent(
    "642.5 per thread",
  );
  expect(screen.getByRole("group", { name: "Open threads" })).toHaveTextContent(
    "7not resolved yet",
  );
  expect(
    screen.getByRole("group", { name: "Documents commented" }),
  ).toHaveTextContent("2");
  const [members, documents] = screen.getAllByRole("table").map(rowsOf);
  expect(members).toEqual([
    ["Member", "Comments", "Threads started"],
    ["LLéa Moreau", "64", "20"],
    ["FFormer member", "0", "6"],
  ]);
  expect(documents).toEqual([
    ["Document", "Repo", "Threads", "Open", "Last"],
    ["plan.mdRate card exportplatform", "platform", "24", "7", "yesterday"],
    ["README.mdWidgetwidget", "widget", "2", "0", "yesterday"],
  ]);
  expect(host.comments).toHaveBeenCalledExactlyOnceWith(FILTERS);
});

it("leaves out the comparisons that would divide by zero", async () => {
  host.comments.mockResolvedValue({
    ...COMMENTS,
    threads: 0,
    previousThreads: 0,
    open: 0,
    byMember: COMMENTS.byMember.map((row) => ({ ...row, comments: 0 })),
  });
  open(NORTHWIND, "/insights?tab=comments");

  expect(
    await screen.findByRole("group", { name: "Comments" }),
  ).toHaveTextContent(/^Comments64$/u);
  expect(
    screen.getByRole("group", { name: "Comment threads" }),
  ).toHaveTextContent(/^Comment threads0$/u);
});

it.each([
  ["/insights?tab=conversations", "No conversations yet"],
  ["/insights?tab=conversations&search=seed", "No conversations yet"],
  ["/insights?tab=conversations&repo=widget", "No conversation matches"],
  ["/insights?tab=comments", "No comments yet"],
  [`/insights?tab=comments&member=${LEA}`, "No comment matches"],
])("says %s is empty with: %s", async (at, title) => {
  host.conversations.mockResolvedValue({
    conversations: 0,
    tasks: 0,
    storedBytes: 0,
    averageBytes: 0,
    byMember: [],
    byRepo: [],
  });
  host.comments.mockResolvedValue({
    threads: 0,
    previousThreads: 3,
    comments: 0,
    open: 0,
    documents: 0,
    byMember: [],
    byDocument: [],
  });
  open(NORTHWIND, at);

  expect(await screen.findByText(title)).toBeInTheDocument();
});

it("keeps the tab in the address, with the filters", async () => {
  const { router } = open(NORTHWIND, "/insights?tab=frictions&repo=widget");
  await screen.findByText("2 frictions");

  await userEvent.click(screen.getByRole("tab", { name: "Comments" }));

  expect(await screen.findByText("By document")).toBeInTheDocument();
  expect(router.state.location.search).toEqual({
    tab: "comments",
    repo: "widget",
  });
  expect(host.comments).toHaveBeenCalledExactlyOnceWith({
    ...FILTERS,
    repo: "widget",
  });

  await userEvent.click(screen.getByRole("tab", { name: "Conversations" }));

  expect(await screen.findByText("By repo")).toBeInTheDocument();
});

it.each([
  ["overview", "Most used skills"],
  ["skills", "Flows"],
  ["conversations", "By member"],
  ["comments", "By member"],
  ["storage", "By kind"],
] as const)("tries again after the %s failed", async (tab, text) => {
  host[tab].mockRejectedValueOnce(new ORPCError("UNEXPECTED"));
  open(NORTHWIND, `/insights?tab=${tab}`);

  expect(
    await screen.findByText("Insights could not be loaded."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  expect(await screen.findByText(text)).toBeInTheDocument();
});

it("shows the overview, with what changed since the previous period", async () => {
  open(NORTHWIND, "/insights?tab=overview");

  const tile = await screen.findByRole("group", { name: "Skill uses" });
  expect(tile).toHaveTextContent("1,300+30% vs previous period");
  expect(screen.getByRole("group", { name: "Flow runs" })).toHaveTextContent(
    /^Flow runs4$/u,
  );
  expect(screen.getByRole("group", { name: "Frictions" })).toHaveTextContent(
    "14−13% vs previous period",
  );
  expect(
    screen.getByRole("group", { name: "Conversations" }),
  ).toHaveTextContent("0−100% vs previous period");
  expect(screen.getByRole("group", { name: "Comments" })).toHaveTextContent(
    "50% vs previous period",
  );
  expect(
    screen.getByRole("group", { name: "Stored on the server" }),
  ).toHaveTextContent("41.8 GBof 200 GB on its disk");
  const [skills, frictions] = screen.getAllByRole("table").map(rowsOf);
  expect(skills).toEqual([
    ["acme:reviewOrg", "1,200"],
    ["tddRepo", "100"],
  ]);
  expect(frictions).toHaveLength(3);
  expect(host.overview).toHaveBeenCalledExactlyOnceWith(FILTERS);
  expect(host.frictions).not.toHaveBeenCalled();
});

it("shows the skill uses of each day, even a day without any", async () => {
  open(NORTHWIND, "/insights?tab=overview");

  const bars = await screen.findByRole("list", { name: "Skill uses per day" });
  expect(
    within(bars)
      .getAllByRole("listitem")
      .map((bar) => bar.textContent),
  ).toEqual(["7 Nov: 1 use", "8 Nov: 0 uses", "9 Nov: 31 uses"]);
});

it("shows the skill uses of each week once the period is long", async () => {
  host.overview.mockResolvedValue({
    ...OVERVIEW,
    perDay: [
      { day: "2026-11-01", uses: 1 },
      { day: "2026-11-02", uses: 2 },
      { day: "2026-11-09", uses: 3 },
    ],
  });
  open(NORTHWIND, "/insights?tab=overview");

  const bars = await screen.findByRole("list", { name: "Skill uses per week" });
  expect(bars).toHaveTextContent("Week of 9 Nov: 3 uses");
});

it("says the overview of a quiet period has nothing", async () => {
  host.overview.mockResolvedValue({
    ...OVERVIEW,
    perDay: [{ day: "2026-11-07", uses: 0 }],
    topSkills: [],
    latestFrictions: [],
  });
  open(NORTHWIND, "/insights?tab=overview");

  expect(
    await screen.findByText("No skill use in the period"),
  ).toBeInTheDocument();
  expect(screen.getByText("No friction in the period")).toBeInTheDocument();
});

it.each([
  ["Most used skills", "skills"],
  ["Latest frictions", "frictions"],
])("goes from %s to its tab, with the filters", async (name, tab) => {
  const { router } = open(NORTHWIND, "/insights?tab=overview&repo=widget");

  await userEvent.click(await screen.findByRole("link", { name }));

  await waitFor(() => {
    expect(router.state.location.search).toEqual({ tab, repo: "widget" });
  });
});

it("shows the skills and the flows, who called them and how far they went", async () => {
  open(NORTHWIND, "/insights?tab=skills");

  await screen.findByText("Flows");
  expect(screen.getAllByRole("table").map(rowsOf)).toEqual([
    [
      ["Skill", "Uses", "Members", "By a person", "By a flow", "By the agent"],
      [
        "acme:reviewOrg1,000 by a person · 150 by a flow · 50 by the agent",
        "1,200",
        "6",
        "1,000",
        "150",
        "50",
      ],
      [
        "tddRepo42 by a person · 36 by a flow · 22 by the agent",
        "100",
        "2",
        "42",
        "36",
        "22",
      ],
    ],
    [
      ["Flow", "Steps", "Runs", "Members", "Reached the last step"],
      ["acme:feature", "4", "3", "2", "67%"],
      ["fix", "Unknown", "1", "1", "0%"],
    ],
  ]);
  expect(host.skills).toHaveBeenCalledExactlyOnceWith({
    ...FILTERS,
    level: null,
    caller: null,
  });
});

it.each([
  [/^Level/, "Organization", { level: "org" }, "All"],
  [/^Called by/, "The agent", { caller: "agent" }, "Anyone"],
])("keeps the chosen %s in the address", async (filter, option, kept, all) => {
  const { router } = open(NORTHWIND, "/insights?tab=skills");
  await screen.findByText("Flows");

  await choose(filter, option);

  await waitFor(() => {
    expect(host.skills).toHaveBeenLastCalledWith({
      ...FILTERS,
      level: null,
      caller: null,
      ...kept,
    });
  });
  expect(router.state.location.search).toEqual({ tab: "skills", ...kept });

  await choose(filter, all);

  await waitFor(() => {
    expect(router.state.location.search).toEqual({ tab: "skills" });
  });
});

it.each([
  ["", "No skill uses yet"],
  ["&repo=widget", "No skill use matches"],
  ["&level=repo", "No skill use matches"],
  ["&caller=flow", "No skill use matches"],
])("says the skills with '%s' are empty with: %s", async (filters, title) => {
  host.skills.mockResolvedValue({ skills: [], flows: [] });
  open(NORTHWIND, `/insights?tab=skills${filters}`);

  expect(await screen.findByText(title)).toBeInTheDocument();
});

it("says which of the skills and the flows has nothing", async () => {
  host.skills.mockResolvedValue({ ...SKILLS, flows: [] });
  open(NORTHWIND, "/insights?tab=skills");

  expect(await screen.findByText("No flow matches")).toBeInTheDocument();

  host.skills.mockResolvedValue({ ...SKILLS, skills: [] });
  await choose(/^Period/, "Last year");

  expect(await screen.findByText("No skill use matches")).toBeInTheDocument();
});

it("shows no zero for the calls of the agent, which not every agent tells", async () => {
  host.skills.mockResolvedValue({
    flows: [],
    skills: SKILLS.skills.map((row) => ({ ...row, byFlow: 0, byAgent: 0 })),
  });
  open(NORTHWIND, "/insights?tab=skills");

  await screen.findByText(/A dash means no agent told/u);
  expect(rowsOf(screen.getByRole("table")).slice(1)).toEqual([
    [
      "acme:reviewOrg1,000 by a person · 0 by a flow",
      "1,200",
      "6",
      "1,000",
      "0",
      "–",
    ],
    ["tddRepo42 by a person · 0 by a flow", "100", "2", "42", "0", "–"],
  ]);
});

it("leaves out of the overview the storage a server does not know yet, and the disk it cannot read", async () => {
  host.overview.mockResolvedValue({
    ...OVERVIEW,
    stored: { bytes: 4_000_000, disk: null },
  });
  open(NORTHWIND, "/insights?tab=overview");
  expect(
    await screen.findByRole("group", { name: "Stored on the server" }),
  ).toHaveTextContent(/^Stored on the server4 MB$/u);

  host.overview.mockResolvedValue({ ...OVERVIEW, stored: null });
  await choose(/^Period/, "Last year");

  await waitFor(() => {
    expect(
      screen.queryByRole("group", { name: "Stored on the server" }),
    ).not.toBeInTheDocument();
  });
});

it("shows what the server stores: its total, its disk, its growth and each kind, the largest first", async () => {
  open(NORTHWIND, `/insights?tab=storage&period=90d&repo=widget&member=${LEA}`);

  expect(
    await screen.findByText(
      "Last 90 days · 41.8 GB today, about 13.6 GB more each month",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText("158.2 GB free on the server's disk of 200 GB"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("progressbar", { name: "Used on the server's disk" }),
  ).toHaveValue(20.9);
  expect(screen.getByRole("figure")).toHaveTextContent(
    "Total stored: 28 GB on 7 Nov, 41.8 GB on 5 Dec",
  );
  expect(rowsOf(screen.getByRole("table", { name: "By kind" }))).toEqual([
    ["Conversations", "38.4 GB"],
    ["Comments", "215 MB"],
    ["later-kind", "92 MB"],
    ["Load history", "0 kB"],
  ]);
  expect(host.storage).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND_ID,
    period: "90d",
  });
});

it.each([
  [-2_000_000, "Last 30 days · 41.8 GB today, about 2 MB less each month"],
  [0, "Last 30 days · 41.8 GB today"],
  [null, "Last 30 days · 41.8 GB today"],
])("words a growth of %s a month as: %s", async (perMonth, text) => {
  host.storage.mockResolvedValue({ ...STORAGE, perMonth });
  open(NORTHWIND, "/insights?tab=storage");

  expect(await screen.findByText(text)).toBeInTheDocument();
});

it("leaves out the curve of a single day, and the disk of a server without one", async () => {
  host.storage.mockResolvedValue({
    ...STORAGE,
    disk: null,
    curve: STORAGE.curve.slice(0, 1),
  });
  open(NORTHWIND, "/insights?tab=storage");

  expect(await screen.findByText("By kind")).toBeInTheDocument();
  expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});

it("has no repo and no member to filter the storage by, and says why", async () => {
  open(NORTHWIND, "/insights?tab=storage&repo=widget");

  const repo = await screen.findByRole("combobox", { name: "Repo All" });
  expect(repo).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("combobox", { name: "Member All" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await userEvent.click(repo);
  expect(screen.queryByRole("option")).not.toBeInTheDocument();

  await userEvent.hover(repo);
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "Storage covers every repo and member",
  );
});

const LIMITED = { ...POLICY, maxBytes: 40_000_000_000 };

const KEPT_90_DAYS = {
  orgId: NORTHWIND_ID,
  kind: "conversations",
  keep: true,
  maxAgeDays: 90,
  maxBytes: null,
};

const OLDER_THAN_90_DAYS = { bytes: 17_300_000_000, count: 812, revision: 1 };

const NEARLY_FULL = {
  ...STORAGE,
  kinds: STORAGE.kinds.map((stored) =>
    stored.kind === "conversations"
      ? { ...stored, policy: LIMITED, percent: 96, runningOut: true }
      : stored,
  ),
};

function withConversations(policy: InsightsStoredKind["policy"]) {
  return {
    ...STORAGE,
    kinds: STORAGE.kinds.map((stored) =>
      stored.kind === "conversations" ? { ...stored, policy } : stored,
    ),
  };
}

function keeping(age: string) {
  return screen.findByRole("combobox", { name: `Conversations for ${age}` });
}

function refusal(code: string) {
  return new ORPCError(code, { defined: true, status: 409, message: code });
}

it("lists what the server keeps of each kind, and sets only the kinds it can delete", async () => {
  host.storage.mockResolvedValue(NEARLY_FULL);
  open(NORTHWIND, "/insights?tab=storage");

  const table = await screen.findByRole("table", {
    name: "What the server keeps",
  });
  expect(
    within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => [
        within(row).getAllByRole("cell")[0]?.textContent,
        within(row).queryAllByRole("combobox").length,
      ]),
  ).toEqual([
    ["Conversations", 2],
    ["Comments", 2],
    ["Load history", 2],
    ["later-kind", 0],
  ]);
  expect(within(table).getByText("38.4 GB")).toHaveTextContent("38.4 GB · 96%");
  expect(
    within(table).getByRole("progressbar", {
      name: "Conversations, of their limit",
    }),
  ).toHaveAttribute("data-tone", "warning");
});

it("applies a change that deletes nothing at once", async () => {
  host.preview.mockResolvedValue({ bytes: 0, count: 0, revision: 1 });
  host.setPolicy.mockResolvedValue({ revision: 2 });
  open(NORTHWIND, "/insights?tab=storage");
  await keeping("Forever");
  host.storage.mockResolvedValue(
    withConversations({ ...POLICY, maxAgeDays: 365, revision: 2 }),
  );

  await choose("Conversations for Forever", "1 year");

  expect(await keeping("1 year")).toBeInTheDocument();
  await waitFor(() => {
    expect(host.storage).toHaveBeenCalledTimes(2);
  });
  expect(host.setPolicy).toHaveBeenCalledExactlyOnceWith({
    ...KEPT_90_DAYS,
    maxAgeDays: 365,
    confirmed: false,
    revision: 1,
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks before a change that deletes, names what goes, and applies it once confirmed", async () => {
  host.preview.mockResolvedValue(OLDER_THAN_90_DAYS);
  host.setPolicy.mockResolvedValue({ revision: 2 });
  open(NORTHWIND, "/insights?tab=storage");

  await choose("Conversations for Forever", "90 days");

  const dialog = await screen.findByRole("dialog", {
    name: "Keep conversations for 90 days?",
  });
  expect(dialog).toHaveTextContent(
    "This deletes the conversations older than 90 days: about 17.3 GB, for every member.",
  );
  expect(host.preview).toHaveBeenCalledExactlyOnceWith(KEPT_90_DAYS);
  expect(host.setPolicy).not.toHaveBeenCalled();

  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Delete and apply/ }),
  );

  await waitFor(() => {
    expect(host.setPolicy).toHaveBeenCalledExactlyOnceWith({
      ...KEPT_90_DAYS,
      confirmed: true,
      revision: 1,
    });
  });
});

it.each([
  [
    "a shared kind",
    "Comments for Forever",
    "90 days",
    "Keep comments for 90 days?",
    "the comments older than 90 days",
  ],
  [
    "a smaller size",
    "Conversations up to No limit",
    "20 GB",
    "Keep up to 20 GB of conversations?",
    "the oldest conversations",
  ],
  [
    "a shorter age",
    "Load history for Forever",
    "30 days",
    "Keep load history for 30 days?",
    "the load history older than 30 days",
  ],
])(
  "names %s in its confirmation",
  async (_case, control, option, title, gone) => {
    host.preview.mockResolvedValue(OLDER_THAN_90_DAYS);
    open(NORTHWIND, "/insights?tab=storage");

    await choose(control, option);

    expect(
      await screen.findByRole("dialog", { name: title }),
    ).toHaveTextContent(`This deletes ${gone}: about 17.3 GB`);
  },
);

it("asks before it stops keeping a kind, which deletes all of it", async () => {
  host.preview.mockResolvedValue({ ...OLDER_THAN_90_DAYS, count: 4 });
  open(NORTHWIND, "/insights?tab=storage");

  await userEvent.click(
    await screen.findByRole("switch", { name: "Keep conversations" }),
  );

  expect(
    await screen.findByRole("dialog", { name: "Stop keeping conversations?" }),
  ).toHaveTextContent("This deletes all the conversations: about 17.3 GB");
  expect(host.preview).toHaveBeenCalledExactlyOnceWith({
    ...KEPT_90_DAYS,
    maxAgeDays: null,
    keep: false,
  });
});

it("asks in other words when keeping a kind again deletes some of it", async () => {
  host.storage.mockResolvedValue(withConversations({ ...POLICY, keep: false }));
  host.preview.mockResolvedValue(OLDER_THAN_90_DAYS);
  open(NORTHWIND, "/insights?tab=storage");

  await userEvent.click(
    await screen.findByRole("switch", { name: "Keep conversations" }),
  );

  expect(
    await screen.findByRole("dialog", {
      name: "Change how conversations are kept?",
    }),
  ).toBeInTheDocument();
});

it("deletes nothing when the admin cancels, and shows the setting as it was", async () => {
  host.preview.mockResolvedValue(OLDER_THAN_90_DAYS);
  open(NORTHWIND, "/insights?tab=storage");
  await choose("Conversations for Forever", "90 days");
  expect(await screen.findByRole("dialog")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

  expect(await keeping("Forever")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.setPolicy).not.toHaveBeenCalled();
});

it("asks again, on the setting as it is now, when someone changed it before the preview", async () => {
  host.preview.mockResolvedValue({ ...OLDER_THAN_90_DAYS, revision: 2 });
  open(NORTHWIND, "/insights?tab=storage");
  await keeping("Forever");
  host.storage.mockResolvedValue(
    withConversations({ ...LIMITED, revision: 2 }),
  );

  await choose("Conversations for Forever", "90 days");

  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Someone changed this setting meanwhile. This deletes",
  );
  expect(host.preview).toHaveBeenLastCalledWith({
    ...KEPT_90_DAYS,
    maxBytes: 40_000_000_000,
  });
  expect(host.setPolicy).not.toHaveBeenCalled();
});

it("asks again, before it deletes anything, when someone changed the setting under the confirmation", async () => {
  host.preview.mockResolvedValueOnce(OLDER_THAN_90_DAYS);
  host.preview.mockResolvedValue({
    bytes: 30_000_000_000,
    count: 900,
    revision: 2,
  });
  host.setPolicy.mockRejectedValueOnce(refusal("STORAGE.POLICY_CHANGED"));
  host.setPolicy.mockResolvedValue({ revision: 3 });
  open(NORTHWIND, "/insights?tab=storage");
  await choose("Conversations for Forever", "90 days");
  const first = await screen.findByRole("dialog");
  host.storage.mockResolvedValue(
    withConversations({ ...LIMITED, revision: 2 }),
  );

  await userEvent.click(
    within(first).getByRole("button", { name: /^Delete and apply/ }),
  );

  const again = await screen.findByText(
    /^Someone changed this setting meanwhile.*about 30 GB/u,
  );
  expect(again).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: /^Delete and apply/ }),
  );
  await waitFor(() => {
    expect(host.setPolicy).toHaveBeenLastCalledWith({
      ...KEPT_90_DAYS,
      maxBytes: 40_000_000_000,
      confirmed: true,
      revision: 2,
    });
  });
});

it("asks when the server finds something to delete that the preview did not", async () => {
  host.preview.mockResolvedValueOnce({ bytes: 0, count: 0, revision: 1 });
  host.preview.mockResolvedValue(OLDER_THAN_90_DAYS);
  host.setPolicy.mockRejectedValue(refusal("STORAGE.CONFIRMATION_NEEDED"));
  open(NORTHWIND, "/insights?tab=storage");

  await choose("Conversations for Forever", "90 days");

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("about 17.3 GB");
  expect(dialog).not.toHaveTextContent("Someone changed");
  expect(host.setPolicy).toHaveBeenCalledTimes(1);
});

it("stops after a few tries on a setting that keeps changing, and says so", async () => {
  host.preview.mockResolvedValue({ bytes: 0, count: 0, revision: 9 });
  open(NORTHWIND, "/insights?tab=storage");

  await choose("Conversations for Forever", "90 days");

  await waitFor(() => {
    expect(host.saveRefused).toHaveBeenCalledOnce();
  });
  expect(await keeping("Forever")).toBeInTheDocument();
  expect(host.setPolicy).not.toHaveBeenCalled();
});

it("says a change the server refused, and shows the setting as it was", async () => {
  host.preview.mockResolvedValue({ bytes: 0, count: 0, revision: 1 });
  host.setPolicy.mockRejectedValue(new Error("offline"));
  open(NORTHWIND, "/insights?tab=storage");

  await choose("Conversations for Forever", "90 days");

  await waitFor(() => {
    expect(host.saveRefused).toHaveBeenCalledOnce();
  });
  expect(await keeping("Forever")).toBeInTheDocument();
});

it("takes one change at a time", async () => {
  host.preview.mockReturnValue(new Promise(() => undefined));
  open(NORTHWIND, "/insights?tab=storage");
  await choose("Conversations for Forever", "90 days");

  await choose("Load history for Forever", "30 days");

  expect(host.preview).toHaveBeenCalledOnce();
  expect(
    screen.getByRole("combobox", { name: "Load history for Forever" }),
  ).toBeInTheDocument();
});

it("keeps offering a limit that is not among the usual ones", async () => {
  host.storage.mockResolvedValue(
    withConversations({ ...POLICY, maxAgeDays: 45, maxBytes: 50_000_000_000 }),
  );
  open(NORTHWIND, "/insights?tab=storage");

  expect(await keeping("45 days")).toBeInTheDocument();
  expect(
    screen.getByRole("combobox", { name: "Conversations up to 50 GB" }),
  ).toBeInTheDocument();
});

function runningOut(queryClient: QueryClient, orgId = NORTHWIND_ID): void {
  const since = "2026-12-01T10:00:00.000Z";
  act(() => {
    queryClient.setQueryData(orpc.insights.watchStorageStatus.key(), {
      organisations: [
        {
          orgId,
          storageNumber: 1,
          runningOut: true,
          since,
          detail: [
            {
              subject: "conversations",
              bytes: 38_400_000_000,
              limit: 40_000_000_000,
              percent: 96,
              perMonth: 12_600_000_000,
              fullInDays: 4,
              since,
            },
          ],
        },
      ],
      next: 1,
    });
  });
}

it("warns of the storage running out, on every tab, and opens Storage from it", async () => {
  const { router, queryClient } = open();
  await screen.findByText("2 frictions");
  runningOut(queryClient);

  const banner = await screen.findByText(
    "Conversations are at 96% of their limit",
  );
  expect(banner).toBeInTheDocument();
  expect(
    screen.getByRole("tab", { name: /^Storage\s*Running out of storage$/ }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Open Storage" }));

  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({ tab: "storage" });
  });
  expect(
    screen.getByText("Conversations are at 96% of their limit"),
  ).toBeInTheDocument();
  await waitFor(() => {
    expect(
      screen.queryByRole("button", { name: "Open Storage" }),
    ).not.toBeInTheDocument();
  });
});

it("says nothing of the storage of another organisation", async () => {
  const { queryClient } = open();
  await screen.findByText("2 frictions");
  runningOut(queryClient, "0193f5a0-7c1e-7a00-8000-000000000002");

  expect(
    screen.queryByText("Conversations are at 96% of their limit"),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Storage" })).toBeInTheDocument();
});

it("shows who shares their load, and what the repos, the tasks, the versions and the commits take", async () => {
  open(NORTHWIND, "/insights?tab=load");

  expect(
    rowsOf(await screen.findByRole("table", { name: "Who shares" })),
  ).toEqual([
    ["Member", "Load", "Last hour received"],
    ["LLéa Moreau", "Shares", "yesterday"],
    ["SSam Roy", "Does not share", "None"],
    ["AAna Díaz", "Not known yet", "None"],
  ]);
  expect(rowsOf(screen.getByRole("table", { name: "Repos" }))).toEqual([
    ["Repo", "Median CPU", "Peak CPU", "Peak memory"],
    ["platformpeak 410%", "95%", "410%", "3.4 GB"],
  ]);
  expect(rowsOf(screen.getByRole("table", { name: "Tasks" }))).toEqual([
    ["Task", "Median CPU", "Peak CPU", "Peak memory"],
    ["Rate card exportplatformpeak 410%", "180%", "410%", "3.4 GB"],
    ["Flaky loginwidgetpeak 12%", "0%", "12%", "210 MB"],
  ]);
  expect(
    rowsOf(screen.getByRole("table", { name: "By Verdikt version" })),
  ).toEqual([
    ["Version", "Hours", "Median CPU", "Peak CPU", "Peak memory"],
    ["0.6.0peak 300% · 1 hour", "1", "80%", "300%", "2 GB"],
    ["0.5.0peak 410% · 1,200 hours", "1,200", "160%", "410%", "3.4 GB"],
  ]);
  expect(rowsOf(screen.getByRole("table", { name: "By commit" }))).toEqual([
    ["Commit", "Hours", "Median CPU", "Peak CPU", "Peak memory"],
    ["1f0c9e7yesterdaypeak 410% · 4 hours", "4", "180%", "410%", "3.4 GB"],
  ]);
  expect(host.load).toHaveBeenCalledExactlyOnceWith(FILTERS);
});

it("says who shares even when no load was received", async () => {
  host.load.mockResolvedValue({ ...LOAD, ...NO_LOAD });

  open(NORTHWIND, "/insights?tab=load");

  expect(await screen.findByText("No load yet")).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Who shares" })).toBeInTheDocument();
  expect(
    screen.queryByRole("table", { name: "Tasks" }),
  ).not.toBeInTheDocument();
});

it("says the filters match no member and no load", async () => {
  host.load.mockResolvedValue({ ...NO_LOAD, sharing: [] });

  open(NORTHWIND, "/insights?tab=load&repo=widget");

  expect(await screen.findByText("No load matches")).toBeInTheDocument();
  expect(screen.getByText("No member matches")).toBeInTheDocument();
});

it("says which of the versions and the commits has no load", async () => {
  host.load.mockResolvedValue({ ...LOAD, byVersion: [], byCommit: [] });

  open(NORTHWIND, "/insights?tab=load");

  expect(await screen.findAllByText("No load matches")).toHaveLength(2);
});

import type { FlowDetail, FlowGroups, FlowOpened, OpenInList } from "@repo/sdk";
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
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      groups: () => host.groups(),
      get: (input) => host.get(input),
      open: (input) => host.open(input),
    },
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
      chain: ["northwind:review"],
      launchable: true,
      problem: null,
    },
  ],
};

const GROUPS: FlowGroups = {
  groups: [
    {
      kind: "project",
      repoPath: ROOT,
      label: "platform",
      path: ".verdikt/flows/",
      flows: [
        {
          id: SHIP_ID,
          token: "/ship",
          name: "ship",
          description: "Research then build.",
          level: "project",
          repoPath: ROOT,
          stepCount: 2,
          chain: ["research", "implement"],
          launchable: true,
          problem: null,
        },
      ],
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
          chain: ["deploy"],
          launchable: false,
          problem: "Step 1 calls /deploy, a skill this repo does not have.",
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
  editUrl: null,
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  defaults: { model: null, effort: "high", permissions: "default" },
  steps: [
    {
      skill: "research",
      description: "Map how the code works today.",
      transition: "goes-on",
      model: null,
      effort: null,
      problem: null,
    },
    {
      skill: "implement",
      description: null,
      transition: "waits",
      model: null,
      effort: "medium",
      problem: null,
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
  editUrl:
    "https://github.com/northwind/agent-skills/blob/HEAD/flows/ship.yaml",
  label: "northwind/agent-skills",
  path: "flows/ship.yaml",
  defaults: { model: null, effort: "high", permissions: "default" },
  steps: [
    {
      skill: "northwind:review",
      description: "Read the diff.",
      transition: "waits",
      model: null,
      effort: null,
      problem: null,
    },
  ],
};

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

it("lists the flows grouped by place, with the path of each group, the chain of skills and the count", async () => {
  renderAt("/flows");

  const platform = await screen.findByRole("region", { name: /^platform/u });
  expect(platform).toHaveTextContent("platform.verdikt/flows/");
  expect(within(platform).getByRole("link")).toHaveTextContent(
    "/shipResearch then build.researchimplement",
  );
  const personal = screen.getByRole("region", { name: /^Personal/u });
  expect(within(personal).getByRole("link")).toHaveTextContent(
    "Step 1 calls /deploy, a skill this repo does not have.",
  );
  expect(screen.getByRole("banner")).toHaveTextContent("Flows2");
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
    "1/researchMap how the code works today.HighGoes on by itself2/implementMedium",
  );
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

it("opens the file of a flow its repo does not host on GitHub in the default editor", async () => {
  renderAt(detailOf(SHIP_ID));

  fireEvent.click(await screen.findByRole("button", { name: "Open in Zed" }));

  await vi.waitFor(() => {
    expect(host.open).toHaveBeenCalledWith({ id: SHIP_ID });
  });
});

it("edits a flow of a repo hosted on GitHub there, and offers no editor", async () => {
  const opened = vi.fn();
  vi.stubGlobal("open", opened);
  const editUrl =
    "https://github.com/northwind/platform/blob/main/.verdikt/flows/ship.yaml";
  host.get.mockResolvedValue({ ...SHIP, editUrl });
  renderAt(detailOf(SHIP_ID));

  fireEvent.click(
    await screen.findByRole("button", { name: "Edit on GitHub" }),
  );

  expect(opened).toHaveBeenCalledWith(editUrl, "_blank", "noopener");
  expect(
    screen.queryByRole("button", { name: /^Open in/u }),
  ).not.toBeInTheDocument();
  expect(host.open).not.toHaveBeenCalled();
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
    within(regions[0] ?? document.body).getByRole("link"),
  ).toHaveTextContent(
    "/northwind:shipReview then open the PR.northwind:review",
  );
  expect(host.refresh).toHaveBeenCalledTimes(1);
});

it("shows an organisation flow read-only, with a way to edit it on GitHub", async () => {
  const opened = vi.fn();
  vi.stubGlobal("open", opened);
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
  expect(
    screen.getAllByRole("button").map((button) => button.textContent),
  ).toEqual(["Edit on GitHub"]);

  fireEvent.click(screen.getByRole("button", { name: "Edit on GitHub" }));

  expect(opened).toHaveBeenCalledWith(
    "https://github.com/northwind/agent-skills/blob/HEAD/flows/ship.yaml",
    "_blank",
    "noopener",
  );
});

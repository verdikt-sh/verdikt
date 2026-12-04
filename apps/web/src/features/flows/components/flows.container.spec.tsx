import type {
  CreatedFlow,
  EditFlowInput,
  FlowDetail,
  FlowGroups,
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
  create: vi.fn<() => Promise<CreatedFlow>>(),
  edit: vi.fn<(input: EditFlowInput) => Promise<FlowDetail>>(),
  refresh: vi.fn<() => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      groups: () => host.groups(),
      get: (input) => host.get(input),
      create: () => host.create(),
      edit: (input) => host.edit(input),
    },
    organisationPlugin: { refresh: () => host.refresh() },
  });
});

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
  editable: true,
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
  allowedSkills: [
    { name: "implement", description: null },
    { name: "research", description: "Map how the code works today." },
    { name: "review", description: "Read the diff." },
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
  editable: false,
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
  allowedSkills: [{ name: "northwind:review", description: "Read the diff." }],
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.refresh.mockReset();
  host.refresh.mockResolvedValue(null);
  host.groups.mockReset();
  host.groups.mockResolvedValue(GROUPS);
  host.get.mockReset();
  host.get.mockResolvedValue(SHIP);
  host.create.mockReset();
  host.edit.mockReset();
  host.edit.mockImplementation(({ id }) => Promise.resolve({ ...SHIP, id }));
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

function openMenu(name: string | RegExp): void {
  fireEvent.pointerDown(screen.getByRole("button", { name }), {
    button: 0,
    ctrlKey: false,
  });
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

it("creates a flow on New flow and opens it", async () => {
  host.create.mockResolvedValue({ id: "personal::new-flow" });
  const { pathname } = renderAt("/flows");

  fireEvent.click(await screen.findByRole("button", { name: "New flow" }));

  await vi.waitFor(() => {
    expect(pathname()).toBe(detailOf("personal::new-flow"));
  });
  expect(host.get).toHaveBeenCalledWith({ id: "personal::new-flow" });
});

async function renameField(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: "/ship" }));
  return screen.getByRole("textbox", { name: "Flow name" });
}

it("shows a flow: breadcrumb, name, description, place, defaults and steps with what joins them", async () => {
  renderAt(detailOf(SHIP_ID));

  expect(
    await screen.findByRole("heading", { level: 1, name: "/ship" }),
  ).toBeVisible();
  expect(
    screen.getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("Flowsship");
  expect(screen.getByRole("textbox", { name: "Flow description" })).toHaveValue(
    "Research then build.",
  );
  expect(screen.getByText("platform · .verdikt/flows/ship.yaml")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Effort: High" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Permissions: Default" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Step 1 settings: High" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Step 2 settings: Medium" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "After this step: Goes on by itself" }),
  ).toBeInTheDocument();
  expect(
    screen.getAllByRole("button", { name: /^After this step/u }),
  ).toHaveLength(1);
});

it("renames the flow when its name is edited in place, and follows its new id", async () => {
  host.edit.mockResolvedValue({
    ...SHIP,
    id: `project:${ROOT}:release`,
    name: "release",
  });
  const { pathname } = renderAt(detailOf(SHIP_ID));
  const name = await renameField();

  fireEvent.change(name, { target: { value: "release" } });
  fireEvent.keyDown(name, { key: "Enter" });

  await vi.waitFor(() => {
    expect(pathname()).toBe(detailOf(`project:${ROOT}:release`));
  });
  expect(host.edit).toHaveBeenCalledWith({
    id: SHIP_ID,
    edit: { kind: "rename", name: "release" },
  });
});

it("leaves the name as it was on Escape", async () => {
  renderAt(detailOf(SHIP_ID));
  const name = await renameField();

  fireEvent.change(name, { target: { value: "release" } });
  fireEvent.keyDown(name, { key: "Escape" });

  expect(
    await screen.findByRole("heading", { level: 1, name: "/ship" }),
  ).toBeVisible();
  expect(host.edit).not.toHaveBeenCalled();
});

it("writes an emptied description as none", async () => {
  renderAt(detailOf(SHIP_ID));
  const description = await screen.findByRole("textbox", {
    name: "Flow description",
  });

  fireEvent.change(description, { target: { value: "  " } });
  fireEvent.blur(description);

  await vi.waitFor(() => {
    expect(host.edit).toHaveBeenCalledWith({
      id: SHIP_ID,
      edit: { kind: "describe", description: null },
    });
  });
});

it("adds a step from the skills the flow may call", async () => {
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  openMenu("Skills: Add step");
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: /^\/review/u }),
  );

  await vi.waitFor(() => {
    expect(host.edit).toHaveBeenCalledWith({
      id: SHIP_ID,
      edit: { kind: "addStep", skill: "review" },
    });
  });
});

it("sets what happens after a step", async () => {
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  openMenu("After this step: Goes on by itself");
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: /^Waits for you/u }),
  );

  await vi.waitFor(() => {
    expect(host.edit).toHaveBeenCalledWith({
      id: SHIP_ID,
      edit: { kind: "setTransition", index: 0, transition: "waits" },
    });
  });
});

it("sets the flow's default permissions", async () => {
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  openMenu("Permissions: Default");
  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^Auto/u }));

  await vi.waitFor(() => {
    expect(host.edit).toHaveBeenCalledWith({
      id: SHIP_ID,
      edit: { kind: "setDefaults", defaults: { permissions: "auto" } },
    });
  });
});

it("sets a step's own effort, and gives it back to the flow default", async () => {
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  openMenu("Step 1 settings: High");
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Low" }));
  await vi.waitFor(() => {
    expect(host.edit).toHaveBeenCalledWith({
      id: SHIP_ID,
      edit: { kind: "setStep", index: 0, model: null, effort: "low" },
    });
  });

  openMenu("Step 2 settings: Medium");
  const efforts = await screen.findAllByRole("menuitemradio", {
    name: "Flow default",
  });
  fireEvent.click(efforts[1] ?? efforts[0] ?? document.body);
  await vi.waitFor(() => {
    expect(host.edit).toHaveBeenCalledWith({
      id: SHIP_ID,
      edit: { kind: "setStep", index: 1, model: null, effort: null },
    });
  });
});

it("removes a step from its menu, the last item", async () => {
  renderAt(detailOf(SHIP_ID));

  await screen.findByRole("heading", { level: 1, name: "/ship" });
  openMenu("Step 2 settings: Medium");
  const menu = await screen.findByRole("menu");
  const remove = within(menu).getByRole("menuitem", { name: "Remove step" });
  const lastChoice = within(menu).getAllByRole("menuitemradio").at(-1);
  expect(lastChoice?.compareDocumentPosition(remove) ?? 0).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  fireEvent.click(remove);

  await vi.waitFor(() => {
    expect(host.edit).toHaveBeenCalledWith({
      id: SHIP_ID,
      edit: { kind: "removeStep", index: 1 },
    });
  });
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

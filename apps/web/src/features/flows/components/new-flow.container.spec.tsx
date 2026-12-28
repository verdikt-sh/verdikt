import type {
  AddedRepo,
  Agent,
  AgentList,
  AgentModels,
  FlowFileCreated,
  FlowGroups,
  FoundAgent,
  OpenInList,
  PreferenceDone,
  Preferences,
  RepoList,
  SetPreferenceInput,
} from "@repo/sdk";
import type { FlowConversationTask, NewFlowInput } from "@repo/sdk/task";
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

import { AGENTS, CLAUDE, CODEX, INSTALLATION } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewFlowContainer } from "~/features/flows/new-flow.container";

const host = vi.hoisted(() => ({
  newFlowTask: vi.fn<(input: NewFlowInput) => Promise<FlowConversationTask>>(),
  createFile:
    vi.fn<
      (input: {
        repoId: string | null;
        level: string;
        name: string;
      }) => Promise<FlowFileCreated>
    >(),
  groups: vi.fn<() => Promise<FlowGroups>>(),
  repos: vi.fn<() => Promise<RepoList>>(),
  addRepo: vi.fn<() => Promise<AddedRepo>>(),
  preferences: vi.fn<() => Promise<Preferences>>(),
  setPreference:
    vi.fn<(input: SetPreferenceInput) => Promise<PreferenceDone>>(),
  agents: vi.fn<() => Promise<AgentList>>(),
  findAgent: vi.fn<(input: { agent: string }) => Promise<FoundAgent>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      groups: () => host.groups(),
      createFile: (input) => host.createFile(input),
    },
    task: {
      newFlow: (input) => host.newFlowTask(input),
    },
    repo: { list: () => host.repos(), add: () => host.addRepo() },
    preference: {
      get: () => host.preferences(),
      set: (input) => host.setPreference(input),
    },
    agentProvider: {
      list: () => host.agents(),
      find: (input) => host.findAgent(input),
      models: () => Promise.resolve(MODELS),
    },
    openIn: { list: () => Promise.resolve(OPEN_IN) },
  });
});

const PLATFORM = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
  firstName: "ada",
  root: "/code/platform",
  startBranch: null,
};

const WIDGET = {
  id: "0190a4c0-0000-7000-8000-0000000000bb",
  name: "widget",
  firstName: "ada",
  root: "/code/widget",
  startBranch: null,
};

const OPEN_IN: OpenInList = {
  items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
  detected: true,
};

const WRITING_CODEX: Agent = {
  ...CODEX,
  capabilities: [...CODEX.capabilities, "command"],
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
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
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

function conversationOf(input: NewFlowInput): FlowConversationTask {
  return {
    id: input.id,
    title: "New flow /release-notes",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [
      {
        id: input.session.id,
        title: "New flow",
        status: "working",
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
      path: "/code/platform",
      failure: null,
    },
    state: "on",
    flowStep: {
      kind: "session",
      sessionId: input.session.id,
    },
    flowId: FLOW_ID,
  };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
  for (const call of Object.values(host)) call.mockReset();
  host.preferences.mockResolvedValue(PREFERENCES);
  host.setPreference.mockResolvedValue(null);
  host.agents.mockResolvedValue({ agents: AGENTS });
  host.findAgent.mockResolvedValue({ installation: INSTALLATION });
  host.groups.mockResolvedValue({ groups: [] });
  host.repos.mockResolvedValue({ repos: [PLATFORM] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const FLOW_AT = `/flows/${encodeURIComponent(FLOW_ID)}`;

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
          path: "/flows/$flowId",
          component: () => null,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/$flowId/edit",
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
  };
}

it("asks Claude for the flow with its name, place and request, then opens the conversation beside the flow", async () => {
  const user = userEvent.setup();
  host.newFlowTask.mockImplementation((input) =>
    Promise.resolve(conversationOf(input)),
  );
  const view = renderAt("/flows/new");

  const ask = await screen.findByRole("button", { name: /^Ask Claude/u });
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
    expect(view.pathname()).toBe(`${FLOW_AT}/edit`);
  });
  const [input] = host.newFlowTask.mock.calls[0] ?? [];
  expect(view.search()).toEqual({ conversation: input?.id });
  expect(host.newFlowTask).toHaveBeenCalledWith(
    expect.objectContaining({
      repoId: null,
      level: "personal",
      name: "release-notes",
      from: null,
      request: "Draft release notes.",
    }),
  );
});

it("asks the agent chosen in New task when it can write a flow, and offers the others found", async () => {
  const user = userEvent.setup();
  host.newFlowTask.mockImplementation((input) =>
    Promise.resolve(conversationOf(input)),
  );
  host.preferences.mockResolvedValue({ ...PREFERENCES, agent: "codex" });
  host.agents.mockResolvedValue({ agents: [CLAUDE, WRITING_CODEX] });
  renderAt("/flows/new");

  const ask = await screen.findByRole("button", { name: /^Ask Codex/u });
  expect(
    screen.getByText(/^Codex writes the flow and its scripts/u),
  ).toBeVisible();
  await user.type(
    screen.getByRole("textbox", { name: "Name" }),
    "release-notes",
  );
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Draft release notes.",
  );
  await user.click(ask);
  await vi.waitFor(() => {
    expect(host.newFlowTask).toHaveBeenCalledWith(
      expect.objectContaining({
        session: expect.objectContaining({ agent: "codex", model: "default" }),
      }),
    );
  });
});

it("keeps the agent picked for the flow as the chosen one", async () => {
  const user = userEvent.setup();
  host.agents.mockResolvedValue({ agents: [CLAUDE, WRITING_CODEX] });
  renderAt("/flows/new");

  await user.click(await screen.findByRole("button", { name: /^Agent/u }));
  await user.click(await screen.findByRole("menuitemradio", { name: "Codex" }));

  expect(host.setPreference).toHaveBeenCalledWith({
    name: "agent",
    value: "codex",
  });
});

it("asks another agent than the chosen one when that one cannot write a flow, with no choice of one", async () => {
  host.preferences.mockResolvedValue({ ...PREFERENCES, agent: "codex" });
  renderAt("/flows/new");

  expect(
    await screen.findByRole("button", { name: /^Ask Claude/u }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /^Agent/u }),
  ).not.toBeInTheDocument();
});

it("asks no agent when none found here can write a flow, and leaves the empty file", async () => {
  host.findAgent.mockImplementation(({ agent }) =>
    Promise.resolve({ installation: agent === "codex" ? INSTALLATION : null }),
  );
  renderAt("/flows/new");

  expect(await screen.findByText("Write it yourself:")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /^Ask/u }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "What the flow should do" }),
  ).not.toBeInTheDocument();
});

const PLATFORM_FLOWS: FlowGroups = {
  groups: [
    {
      kind: "project",
      repoPath: "/code/platform",
      label: "platform",
      path: ".verdikt/flows",
      baseRefMissing: false,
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
          notReadyIn: [],
          launchAsk: "text",
          inputs: [],
          onCheckout: false,
          launchable: true,
          problem: null,
          local: null,
          deletedLocally: false,
          labels: [],
        },
      ],
    },
  ],
};

it("says as it is typed that a name is refused or taken, and asks nothing with it", async () => {
  const user = userEvent.setup();
  host.groups.mockResolvedValue(PLATFORM_FLOWS);
  renderAt("/flows/new");
  const ask = await screen.findByRole("button", { name: /^Ask Claude/u });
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
      "Claude writes the flow and its scripts in ~/.verdikt/flows/, so you have it in all your repositories. Then Verdikt checks the file. Nothing is pushed.",
    ),
  ).toBeVisible();
});

it("lets the user choose the repository the flow is saved in", async () => {
  const user = userEvent.setup();
  host.repos.mockResolvedValue({ repos: [PLATFORM, WIDGET] });
  host.newFlowTask.mockReturnValue(new Promise(() => undefined));
  renderAt("/flows/new");
  await user.type(
    await screen.findByRole("textbox", { name: "Name" }),
    "notes",
  );
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Draft release notes.",
  );

  await user.click(screen.getByRole("combobox", { name: "Repository" }));
  await user.click(await screen.findByRole("option", { name: "widget" }));
  await user.click(screen.getByRole("button", { name: /^Ask Claude/u }));

  await vi.waitFor(() => {
    expect(host.newFlowTask).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: WIDGET.id, level: "project" }),
    );
  });
});

it("asks Claude once when the button is clicked twice at once", async () => {
  const user = userEvent.setup();
  host.newFlowTask.mockReturnValue(new Promise(() => undefined));
  renderAt("/flows/new");
  const ask = await screen.findByRole("button", { name: /^Ask Claude/u });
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
  const ask = await screen.findByRole("button", { name: /^Ask Claude/u });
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
    expect(view.pathname()).toBe(FLOW_AT);
  });
  expect(host.createFile).toHaveBeenCalledWith({
    repoId: PLATFORM.id,
    level: "project",
    name: "release-notes",
  });
  expect(host.newFlowTask).not.toHaveBeenCalled();
});

it("asks where the flow is saved first, and its repository only when it is saved in one", async () => {
  const user = userEvent.setup();
  renderAt("/flows/new");

  await screen.findByRole("combobox", { name: "Repository" });
  const places = screen.getByRole("group", { name: "Saved in" });
  expect(
    within(places)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["A repository.verdikt/flows/", "Personal~/.verdikt/flows/"]);
  expect(
    places.compareDocumentPosition(
      screen.getByRole("textbox", { name: "Name" }),
    ),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

  await user.click(screen.getByRole("button", { name: /^Personal/u }));
  expect(
    screen.queryByRole("combobox", { name: "Repository" }),
  ).not.toBeInTheDocument();
});

it("adds a repository from the end of the list, and saves the flow in it", async () => {
  const user = userEvent.setup();
  host.addRepo.mockResolvedValue(WIDGET);
  renderAt("/flows/new");

  await user.click(await screen.findByRole("combobox", { name: "Repository" }));
  expect(
    (await screen.findAllByRole("option")).map((option) => option.textContent),
  ).toEqual(["platform", "Add repository…"]);
  host.repos.mockResolvedValue({ repos: [PLATFORM, WIDGET] });
  await user.click(screen.getByRole("option", { name: "Add repository…" }));

  await vi.waitFor(() => {
    expect(
      screen.getByRole("combobox", { name: "Repository" }),
    ).toHaveTextContent("widget");
  });
});

it("opens on the repository it was asked for", async () => {
  host.repos.mockResolvedValue({ repos: [PLATFORM, WIDGET] });
  renderAt(`/flows/new?repo=${WIDGET.id}`);

  expect(
    await screen.findByRole("combobox", { name: "Repository" }),
  ).toHaveTextContent("widget");
});

it("offers a copy of the flows of the chosen place alone, and none where there is none", async () => {
  const user = userEvent.setup();
  host.groups.mockResolvedValue(PLATFORM_FLOWS);
  renderAt("/flows/new");

  await user.click(
    await screen.findByRole("button", { name: "Copy of a flow" }),
  );
  await user.click(screen.getByRole("combobox", { name: "Flow to copy" }));
  expect(
    (await screen.findAllByRole("option")).map((option) => option.textContent),
  ).toEqual(["/ship"]);
  await user.keyboard("{Escape}");

  await user.click(screen.getByRole("button", { name: /^Personal/u }));
  for (const gone of ["Start from", "Empty", "Copy of a flow"]) {
    expect(screen.queryByText(gone)).not.toBeInTheDocument();
  }
  expect(
    screen.queryByRole("combobox", { name: "Flow to copy" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Name" })).toBeVisible();

  await user.click(screen.getByRole("button", { name: /^A repository/u }));
  expect(screen.getByText("Start from")).toBeVisible();
});

it("sends with the shortcut even while a menu has the focus", async () => {
  const user = userEvent.setup();
  host.newFlowTask.mockReturnValue(new Promise(() => undefined));
  renderAt("/flows/new");
  await user.type(
    await screen.findByRole("textbox", { name: "Name" }),
    "notes",
  );
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Draft release notes.",
  );
  const menu = screen.getByRole("combobox", { name: "Repository" });
  menu.focus();

  await user.keyboard("{Meta>}{Enter}{/Meta}");

  await vi.waitFor(() => {
    expect(host.newFlowTask).toHaveBeenCalledTimes(1);
  });
  expect(menu).toHaveAttribute("aria-expanded", "false");
});

it("offers to add a repository when none is connected, and still writes a Personal flow", async () => {
  const user = userEvent.setup();
  host.repos.mockResolvedValue({ repos: [] });
  host.addRepo.mockResolvedValue(PLATFORM);
  renderAt("/flows/new");

  expect(await screen.findByText("No repository connected")).toBeVisible();
  expect(
    screen.getByText("Flows live in a repository. Add one to get started."),
  ).toBeVisible();
  expect(
    screen.queryByRole("textbox", { name: "Name" }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: /^Personal/u }));
  expect(screen.getByRole("textbox", { name: "Name" })).toBeVisible();

  await user.click(screen.getByRole("button", { name: /^A repository/u }));
  host.repos.mockResolvedValue({ repos: [PLATFORM] });
  await user.click(screen.getByRole("button", { name: "Add repository" }));
  expect(
    await screen.findByRole("combobox", { name: "Repository" }),
  ).toHaveTextContent("platform");
});

it("keeps the name and the request typed while the user goes through a place with no repository", async () => {
  const user = userEvent.setup();
  host.repos.mockResolvedValue({ repos: [] });
  renderAt("/flows/new");
  await user.click(await screen.findByRole("button", { name: /^Personal/u }));
  await user.type(screen.getByRole("textbox", { name: "Name" }), "notes");
  await user.type(
    screen.getByRole("textbox", { name: "What the flow should do" }),
    "Draft release notes.",
  );

  await user.click(screen.getByRole("button", { name: /^A repository/u }));
  expect(screen.getByText("No repository connected")).toBeVisible();
  await user.click(screen.getByRole("button", { name: /^Personal/u }));

  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("notes");
  expect(
    screen.getByRole("textbox", { name: "What the flow should do" }),
  ).toHaveValue("Draft release notes.");
});

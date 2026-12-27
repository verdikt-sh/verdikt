import type {
  AddedRepo,
  ClaudeModels,
  AddFlowExampleInput,
  FlowExampleAdded,
  FlowExampleList,
  FlowFileCreated,
  FlowGroups,
  OpenInList,
  Preferences,
  RepoList,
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
  examples: vi.fn<() => Promise<FlowExampleList>>(),
  addExample:
    vi.fn<(input: AddFlowExampleInput) => Promise<FlowExampleAdded>>(),
  groups: vi.fn<() => Promise<FlowGroups>>(),
  repos: vi.fn<() => Promise<RepoList>>(),
  addRepo: vi.fn<() => Promise<AddedRepo>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      groups: () => host.groups(),
      createFile: (input) => host.createFile(input),
      examples: () => host.examples(),
      addExample: (input) => host.addExample(input),
    },
    task: {
      newFlow: (input) => host.newFlowTask(input),
    },
    repo: { list: () => host.repos(), add: () => host.addRepo() },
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
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "claude",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  shortcuts: {},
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
  host.groups.mockResolvedValue({ groups: [] });
  host.examples.mockResolvedValue({ examples: [] });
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

const IMPROVE_TOOLS: FlowExampleList["examples"][number] = {
  name: "improve-tools",
  description: "Improve our tools from what went wrong this week",
  taken: false,
  files: [
    { path: ".claude/skills/open-pr/SKILL.md", exists: true },
    { path: ".verdikt/flows/improve-tools.yaml", exists: false },
  ],
};

it("adds an example to the repository as files of its own, then opens the flow", async () => {
  const user = userEvent.setup();
  const id = "project:/code/platform:improve-tools";
  host.examples.mockResolvedValue({ examples: [IMPROVE_TOOLS] });
  host.addExample.mockResolvedValue({ id });
  const view = renderAt("/flows/new");

  await user.click(await screen.findByRole("button", { name: "Example" }));

  const card = screen.getByRole("region", { name: "/improve-tools" });
  expect(
    within(card)
      .getAllByRole("listitem")
      .map((file) => file.textContent),
  ).toEqual([
    ".claude/skills/open-pr/SKILL.mdalready there, left as it is",
    ".verdikt/flows/improve-tools.yaml",
  ]);
  expect(
    screen.queryByRole("textbox", { name: "Name" }),
  ).not.toBeInTheDocument();
  await user.click(
    within(card).getByRole("button", { name: "Add to platform" }),
  );

  await vi.waitFor(() => {
    expect(view.pathname()).toBe(`/flows/${encodeURIComponent(id)}`);
  });
  expect(host.addExample).toHaveBeenCalledExactlyOnceWith({
    repoId: PLATFORM.id,
    name: "improve-tools",
  });
});

it("does not add an example the repository has already, nor offers one in Personal", async () => {
  const user = userEvent.setup();
  host.examples.mockResolvedValue({
    examples: [{ ...IMPROVE_TOOLS, taken: true }],
  });
  renderAt("/flows/new");

  await user.click(await screen.findByRole("button", { name: "Example" }));

  expect(
    screen.getByText("platform already has a flow named /improve-tools."),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Add to platform" }),
  ).toBeDisabled();

  await user.click(screen.getByRole("button", { name: /^Personal/u }));

  expect(
    screen.queryByRole("button", { name: "Example" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Name" })).toBeVisible();
});

import { ORPCError } from "@orpc/client";
import type {
  FlowDetail,
  FlowSummary,
  Repo,
  RepoBranch,
  StartBranch,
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
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLAUDE } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewTaskContainer } from "~/features/new-task/new-task.container";
import { agentModelsQuery } from "~/lib/agent-queries";
import { flowGroupsQuery, preferencesQuery } from "~/lib/host-queries";
import { NO_FLOW, validateNewTaskSearch } from "~/lib/new-task-search";

type Asked = { repoId: string; startRef: string | null };

const host = vi.hoisted(() => ({
  repos: vi.fn<() => Promise<unknown>>(),
  branches: vi.fn<(input: unknown) => Promise<unknown>>(),
  startFrom: vi.fn<(input: unknown) => Promise<unknown>>(),
  fetchAhead: vi.fn<(input: unknown) => Promise<unknown>>(),
  flows: vi.fn<(input: never) => Promise<unknown>>(),
  flow: vi.fn<(input: never) => Promise<unknown>>(),
  skills: vi.fn<(input: unknown) => Promise<unknown>>(),
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  prepare: vi.fn<(input: unknown) => Promise<unknown>>(),
  findLaunchScript: vi.fn<(input: never) => Promise<unknown>>(),
  notify: vi.fn<(...given: unknown[]) => void>(),
  pending: () => new Promise(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    task: { list: host.pending, create: host.create },
    repo: {
      list: host.repos,
      add: host.pending,
      branches: host.branches,
      startFrom: host.startFrom,
      fetchAhead: host.fetchAhead,
    },
    preference: { get: host.pending, set: host.pending },
    skill: { list: host.skills },
    agentProvider: { find: host.pending, models: host.pending },
    script: {
      trusted: () =>
        Promise.resolve({
          repos: [],
          personalFlows: [],
          personalTools: [],
          personalMcpServers: [],
          portRangeSize: 10,
        }),
    },
    flow: {
      list: host.flows,
      get: host.flow,
      prepare: host.prepare,
      findLaunchScript: host.findLaunchScript,
    },
  } as never);
});

vi.mock("~/lib/notify", async (original) => ({
  ...(await original<object>()),
  notifyFailure: host.notify,
}));

const NEXT = "refs/remotes/origin/next";
const OLD = "refs/remotes/origin/old";
const TRY = "refs/heads/try";

const PLATFORM: Repo = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
  firstName: "ada",
  root: "/code/platform",
  startBranch: null,
};

const FLOWS_AT: Readonly<Record<string, string>> = {
  [NEXT]: "next-flow",
  [TRY]: "try-flow",
};

function branch(ref: string, given: Partial<RepoBranch> = {}): RepoBranch {
  return {
    ref,
    name: ref.replace(/^refs\/(?:heads|remotes)\//u, ""),
    place: ref.startsWith("refs/heads/") ? "local" : "remote",
    isDefault: false,
    checkedOut: false,
    ...given,
  };
}

const BRANCHES = [
  branch(NEXT),
  branch("refs/remotes/origin/main", { isDefault: true }),
  branch(TRY),
  branch("refs/heads/main", { checkedOut: true }),
];

function summary(name: string): FlowSummary {
  return {
    id: `project:/code/platform:${name}`,
    token: `/${name}`,
    name,
    description: null,
    level: "project",
    repoPath: "/code/platform",
    stepCount: 0,
    launchAsk: "text",
    inputs: [],
    onCheckout: false,
    launchable: true,
    problem: null,
    local: null,
    deletedLocally: false,
    labels: [],
  };
}

function detail(name: string): FlowDetail {
  return {
    ...summary(name),
    deletable: false,
    notReadyIn: [],
    source: null,
    label: "platform",
    path: `.verdikt/flows/${name}.yaml`,
    modelsAsked: [],
    defaults: {
      model: null,
      effort: null,
      permissions: null,
      trustTools: false,
    },
    agents: ["claude"],
    problemDetail: null,
    localChanges: null,
    steps: [],
  };
}

function flowAt(startRef: string | null): string {
  return startRef === null ? "ship" : (FLOWS_AT[startRef] ?? "ship");
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  localStorage.clear();
  let started: StartBranch | null = null;
  host.repos.mockReset().mockImplementation(async () => ({
    repos: [{ ...PLATFORM, startBranch: started }],
  }));
  host.branches.mockReset().mockResolvedValue({ branches: BRANCHES });
  host.startFrom.mockReset().mockImplementation(async (input) => {
    const { ref } = input as { ref: string };
    const chosen = BRANCHES.find((one) => one.ref === ref);
    started =
      chosen === undefined || chosen.isDefault
        ? null
        : { ref, name: chosen.name };
    return null;
  });
  host.fetchAhead.mockReset().mockResolvedValue(null);
  host.flows.mockReset().mockImplementation(async ({ startRef }: Asked) => ({
    flows: [summary(flowAt(startRef))],
  }));
  host.flow
    .mockReset()
    .mockImplementation(async ({ startRef }: Asked) =>
      detail(flowAt(startRef)),
    );
  host.skills.mockReset().mockResolvedValue({ skills: [] });
  host.create.mockReset().mockImplementation(host.pending);
  host.prepare.mockReset().mockResolvedValue({
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [],
  });
  host.findLaunchScript
    .mockReset()
    .mockImplementation(async ({ startRef }: Asked) => ({
      found: startRef === TRY,
    }));
  host.notify.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function openNewTask(at = "/new-task", { baseRefMissing = false } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(preferencesQuery().queryKey, {
    lastRepo: PLATFORM.id,
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
    currentOrganisation: null,
  } as never);
  queryClient.setQueryData(agentModelsQuery(CLAUDE.id).queryKey, {
    complete: true,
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
  });
  queryClient.setQueryData(flowGroupsQuery().queryKey, {
    groups: [
      {
        kind: "project",
        repoPath: PLATFORM.root,
        label: "platform",
        path: ".verdikt/flows/",
        baseRefMissing,
        flows: [],
      },
    ],
  });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Outlet />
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
          path: "/new-task",
          validateSearch: validateNewTaskSearch,
          component: NewTaskContainer,
        }),
      ]),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/sessions/$sessionId",
        component: () => <p>Session</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { search: () => router.state.location.search };
}

function branchField(): Promise<HTMLElement> {
  return screen.findByRole("combobox", { name: "Find a branch" });
}

async function branchRows(): Promise<(string | null)[]> {
  const list = await screen.findByRole("listbox", { name: "Branches" });
  return within(list)
    .queryAllByRole("option")
    .map((row) => row.textContent);
}

async function openBranchesFrom(menu: RegExp): Promise<HTMLElement> {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: menu }));
  await user.click(
    await screen.findByRole("menuitem", { name: /^Start from/u }),
  );
  return branchField();
}

it("names the branch in the menu of the flows, and lists the branches by place, the default first and ticked", async () => {
  openNewTask();
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Flows from: platform" }),
  );
  const row = await screen.findByRole("menuitem", { name: /^Start from/u });
  await waitFor(() => {
    expect(row).toHaveTextContent("Start fromorigin/main");
  });

  await user.click(row);

  expect(await branchField()).toHaveFocus();
  expect(await branchRows()).toEqual([
    "origin/mainDefault",
    "origin/next",
    "try",
    "mainChecked out",
  ]);
  expect(
    within(screen.getByRole("group", { name: "On the remote" })).getAllByRole(
      "option",
    ),
  ).toHaveLength(2);
  expect(
    within(
      screen.getByRole("group", {
        name: "On this computer, committed work only",
      }),
    ).getAllByRole("option"),
  ).toHaveLength(2);
  expect(screen.getByRole("option", { name: /^origin\/main/u })).toBeChecked();
});

it("shows the flows of the start branch, closes the menu, and names the branch beside the repository", async () => {
  openNewTask();
  const user = userEvent.setup();
  await screen.findByRole("option", { name: /^\/ship/u });
  await openBranchesFrom(/^Flows from/u);
  await user.click(await screen.findByRole("option", { name: "origin/next" }));

  expect(
    await screen.findByRole("option", { name: /^\/next-flow/u }),
  ).toBeVisible();
  expect(
    screen.queryByRole("option", { name: /^\/ship/u }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Flows from: platform origin/next" }),
  ).toBeVisible();
  expect(host.startFrom.mock.calls.map(([input]) => input)).toEqual([
    { repoId: PLATFORM.id, ref: NEXT },
  ]);
  await waitFor(() => {
    expect(
      screen.getByRole("combobox", { name: "Filter flows" }),
    ).toHaveFocus();
  });
});

it("finds and chooses a branch with the keyboard alone, and says when none matches", async () => {
  openNewTask();
  const user = userEvent.setup();
  const field = await openBranchesFrom(/^Flows from/u);

  await user.type(field, "zzz");
  expect(await branchRows()).toEqual([]);
  expect(screen.getByText("No branch matches.")).toBeVisible();

  await user.clear(field);
  await user.type(field, "ma");
  expect(await branchRows()).toEqual(["origin/mainDefault", "mainChecked out"]);

  await user.clear(field);
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(screen.getByRole("option", { name: "try" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(field).toHaveFocus();
  await user.keyboard("{Enter}");

  expect(
    await screen.findByRole("option", { name: /^\/try-flow/u }),
  ).toBeVisible();
});

it("closes the branches on Escape without changing the branch or leaving the page", async () => {
  const view = openNewTask(`/new-task?flow=${NO_FLOW}`);
  const user = userEvent.setup();
  await openBranchesFrom(/^Repository/u);

  await user.keyboard("{Escape}");

  await waitFor(() => {
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
  expect(host.startFrom).not.toHaveBeenCalled();
  expect(view.search()).toMatchObject({ flow: NO_FLOW });
});

it("highlights the branch under the pointer, and keeps the field focused", async () => {
  openNewTask();
  const user = userEvent.setup();
  const field = await openBranchesFrom(/^Flows from/u);

  const next = await screen.findByRole("option", { name: "origin/next" });
  await user.hover(next);

  expect(next).toHaveAttribute("aria-selected", "true");
  expect(field).toHaveFocus();
});

it("starts a session without a flow from the branch chosen in the repository menu", async () => {
  openNewTask(`/new-task?flow=${NO_FLOW}`);
  const user = userEvent.setup();
  await openBranchesFrom(/^Repository: platform/u);
  await user.click(await screen.findByRole("option", { name: "try" }));
  expect(
    await screen.findByRole("button", { name: "Repository: platform try" }),
  ).toBeVisible();

  await user.type(
    screen.getByPlaceholderText(/^Describe the task/u),
    "Fix the login",
  );
  await user.click(screen.getByRole("button", { name: /^Launch/u }));

  await waitFor(() => {
    expect(host.create.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({ startRef: TRY }),
    ]);
  });
});

it("names the default branch beside the repository once the branches are read, and does not ask for them", async () => {
  openNewTask(`/new-task?flow=${NO_FLOW}`);
  const user = userEvent.setup();
  expect(
    await screen.findByRole("button", { name: "Repository: platform" }),
  ).toBeVisible();
  expect(host.branches).not.toHaveBeenCalled();

  await openBranchesFrom(/^Repository: platform/u);
  await screen.findByRole("option", { name: "try" });
  await user.keyboard("{Escape}");

  expect(
    await screen.findByRole("button", {
      name: "Repository: platform origin/main",
    }),
  ).toBeVisible();
});

it("chooses the branch from the form of a flow, and reads that flow at the branch", async () => {
  openNewTask("/new-task?flow=project:/code/platform:ship");
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", {
      name: "Start from: platform origin/main",
    }),
  );
  expect(await branchField()).toHaveFocus();
  await user.click(await screen.findByRole("option", { name: "origin/next" }));

  expect(
    await screen.findByRole("button", {
      name: "Start from: platform origin/next",
    }),
  ).toBeVisible();
  await waitFor(() => {
    expect(host.flow.mock.calls.map(([input]) => input)).toContainEqual(
      expect.objectContaining({ startRef: NEXT }),
    );
  });
  expect(
    new URL(
      screen.getByRole<HTMLAnchorElement>("link", { name: /^Open/u }).href,
    ).searchParams.get("startRef"),
  ).toBe(NEXT);
});

it("says the branch is gone, lists no flow of another one, and lets pick again", async () => {
  host.repos.mockResolvedValue({
    repos: [{ ...PLATFORM, startBranch: { ref: OLD, name: "origin/old" } }],
  });
  host.flows.mockImplementation(async ({ startRef }: Asked) => {
    if (startRef === OLD) {
      throw new ORPCError("REPO.BRANCH_GONE", { message: "REPO.BRANCH_GONE" });
    }
    return { flows: [summary(flowAt(startRef))] };
  });
  openNewTask();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "origin/old no longer exists. Pick another branch under Start from.",
  );
  expect(screen.getByRole("option", { name: /^No flow/u })).toBeVisible();
  await openBranchesFrom(/^Flows from: platform origin\/old/u);
  expect(await branchRows()).toHaveLength(4);
});

it("says when the base ref of the repo is missing, until a branch or another source is chosen", async () => {
  openNewTask("/new-task", { baseRefMissing: true });
  const user = userEvent.setup();

  expect(await screen.findByRole("note")).toHaveTextContent(
    "The main branch of the remote was not found Verdikt shows the flows of your checkout instead. Pick a branch under Start from.",
  );
  expect(await screen.findByRole("option", { name: /^\/ship/u })).toBeVisible();

  await user.click(
    await screen.findByRole("button", {
      name: "Flows from: platform",
    }),
  );
  await user.click(
    await screen.findByRole("menuitemradio", { name: /^Personal/u }),
  );
  await waitFor(() => {
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  await user.click(screen.getByRole("button", { name: /^Flows from/u }));
  await user.click(
    await screen.findByRole("menuitemradio", { name: /^platform/u }),
  );
  expect(await screen.findByRole("note")).toBeVisible();

  await openBranchesFrom(/^Flows from/u);
  await user.click(await screen.findByRole("option", { name: "origin/next" }));
  await screen.findByRole("option", { name: /^\/next-flow/u });
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
});

it("says nothing of the base ref when the repo has one", async () => {
  openNewTask();

  await screen.findByRole("option", { name: /^\/ship/u });
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
});

it("puts the branch back when it could not be kept", async () => {
  host.startFrom.mockRejectedValue(new Error("no"));
  openNewTask();
  const user = userEvent.setup();
  await openBranchesFrom(/^Flows from/u);
  await user.click(await screen.findByRole("option", { name: "origin/next" }));

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith(
      expect.any(Error),
      "REPO.BRANCH_NOT_CHOSEN",
    );
  });
  expect(
    await screen.findByRole("button", { name: "Flows from: platform" }),
  ).toBeVisible();
});

it("reads no branch until a menu shows one, then opens the kept ones at once while it reads them again", async () => {
  openNewTask();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /^Flows from/u }));
  expect(await screen.findByText("origin/main")).toBeVisible();
  const read = host.branches.mock.calls.length;
  await user.keyboard("{Escape}");
  host.branches.mockReturnValue(host.pending());

  await openBranchesFrom(/^Flows from/u);

  expect(await branchRows()).toHaveLength(4);
  expect(host.branches.mock.calls.length).toBeGreaterThan(read);
});

it("opens New task without asking for the branches", async () => {
  openNewTask();

  expect(
    await screen.findByRole("button", { name: /^Flows from/u }),
  ).toBeVisible();
  expect(await screen.findByRole("option", { name: /ship/u })).toBeVisible();
  expect(host.branches).not.toHaveBeenCalled();
});

function setupScript(name: string): Promise<HTMLElement> {
  return screen.findByRole("button", { name: `Setup script: ${name}` });
}

function foundScript(): Promise<HTMLElement> {
  return screen.findByText("launch.sh");
}

async function openNoFlow() {
  openNewTask(`/new-task?flow=${NO_FLOW}`);
  const user = userEvent.setup();
  await user.clear(await screen.findByRole("textbox", { name: "Prompt" }));
  return user;
}

function promptField(): HTMLElement {
  return screen.getByRole("textbox", { name: "Prompt" });
}

describe("the setup script of a session without a flow", () => {
  it("follows the branch chosen, and says nothing of either while the script of the new branch is read", async () => {
    const answer = Promise.withResolvers<{ found: boolean }>();
    const user = await openNoFlow();
    expect(await setupScript("Add one")).toBeVisible();
    host.findLaunchScript.mockReturnValue(answer.promise);

    await openBranchesFrom(/^Repository: platform/u);
    await user.click(await screen.findByRole("option", { name: "try" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: /^Setup script/u }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText("Setup script")).toBeVisible();
    expect(host.findLaunchScript).toHaveBeenLastCalledWith({
      repoId: PLATFORM.id,
      startRef: TRY,
    });

    answer.resolve({ found: true });

    expect(await foundScript()).toBeVisible();
  });

  it("learns as it opens of a script committed since it was read", async () => {
    const user = await openNoFlow();
    const button = await setupScript("Add one");
    host.findLaunchScript.mockResolvedValue({ found: true });

    await user.click(button);

    expect(await foundScript()).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names launch.sh with nothing to open", async () => {
    host.findLaunchScript.mockResolvedValue({ found: true });
    await openNoFlow();

    expect(await foundScript()).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Setup script/u }),
    ).not.toBeInTheDocument();
  });

  it("fills the prompt for Claude to write the script, launches nothing, and gives the prompt the focus", async () => {
    const user = await openNoFlow();
    await user.click(await setupScript("Add one"));
    const about = await screen.findByRole("dialog", { name: "Setup script" });
    expect(about).toHaveTextContent("This repository has none.");
    await waitFor(() => {
      expect(about).toHaveTextContent(
        "New tasks use the script once it is on origin/main.",
      );
    });

    await user.click(
      within(about).getByRole("button", { name: "Write it with your agent" }),
    );

    expect(promptField()).toHaveValue(
      "Write .verdikt/launch.sh for this repository. Verdikt runs it once in each new worktree, before the agent starts. Read the repository to find what a fresh checkout needs: install the dependencies, copy the files git ignores such as .env, start the services. VERDIKT_PORT holds the first of 10 ports kept for the task. Keep it short, make it executable, and run it once to check it.",
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(promptField()).toHaveFocus();
    expect(host.prepare).not.toHaveBeenCalled();
    expect(host.create).not.toHaveBeenCalled();
  });

  it("never replaces a prompt already written", async () => {
    const user = await openNoFlow();
    await user.type(
      await screen.findByRole("textbox", { name: "Prompt" }),
      "Fix the login",
    );
    await user.click(await setupScript("Add one"));

    const write = await screen.findByRole("button", {
      name: "Write it with your agent",
    });
    expect(write).toBeDisabled();
    expect(
      screen.getByText(/^Your prompt already has text: empty it first\./u),
    ).toBeVisible();
    await user.click(write);

    expect(promptField()).toHaveValue("Fix the login");
  });

  it("speaks of the branch, not of the repository, on a branch chosen without the script", async () => {
    const user = await openNoFlow();
    await openBranchesFrom(/^Repository: platform/u);
    await user.click(
      await screen.findByRole("option", { name: "origin/next" }),
    );

    await user.click(await setupScript("Add one"));

    const about = await screen.findByRole("dialog", { name: "Setup script" });
    expect(about).toHaveTextContent("This branch has none.");
    expect(about).toHaveTextContent("once it is on origin/next.");
  });

  it("leaves it to the form to say the branch is gone", async () => {
    await openNoFlow();
    await setupScript("Add one");
    host.findLaunchScript.mockRejectedValue(
      new ORPCError("REPO.BRANCH_GONE", { message: "gone" }),
    );
    const user = userEvent.setup();
    await openBranchesFrom(/^Repository: platform/u);
    await user.click(
      await screen.findByRole("option", { name: "origin/next" }),
    );

    await waitFor(() => {
      expect(host.findLaunchScript).toHaveBeenLastCalledWith({
        repoId: PLATFORM.id,
        startRef: NEXT,
      });
      expect(
        screen.queryByRole("button", { name: /^Setup script/u }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByText("Could not be read")).not.toBeInTheDocument();
  });

  it("says the script is not used by a flow that runs in the checkout", async () => {
    host.findLaunchScript.mockResolvedValue({ found: true });
    host.flows.mockResolvedValue({
      flows: [{ ...summary("ship"), onCheckout: true }],
    });
    const user = await openNoFlow();
    await foundScript();

    await user.type(promptField(), "/ship the login");

    expect(await screen.findByText("Not used in your checkout")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Setup script/u }),
    ).not.toBeInTheDocument();
  });

  it("offers to write no script when git could not tell whether there is one, and reads again on demand", async () => {
    host.findLaunchScript.mockRejectedValue(new Error("git died"));
    const user = await openNoFlow();

    expect(await screen.findByText("Could not be read")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Setup script/u }),
    ).not.toBeInTheDocument();
    host.findLaunchScript.mockResolvedValue({ found: true });

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await foundScript()).toBeVisible();
  });
});

async function openPrompt(): Promise<HTMLElement> {
  openNewTask(`/new-task?flow=${NO_FLOW}`);
  await screen.findByRole("button", { name: /^Repository: platform/u });
  return screen.findByRole("textbox", { name: "Prompt" });
}

const fetchesAsked = () => host.fetchAhead.mock.calls.map(([input]) => input);

describe("the fetch ahead of a new task", () => {
  it("is asked for as the user starts to write, not as New task opens nor at each key", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const user = userEvent.setup();
    const field = await openPrompt();
    expect(fetchesAsked()).toEqual([]);

    await user.type(field, "Fix the login");
    expect(fetchesAsked()).toEqual([{ repoId: PLATFORM.id, startRef: null }]);

    vi.setSystemTime(Date.now() + 5000);
    await user.type(field, " on Safari");
    expect(fetchesAsked()).toHaveLength(2);
  });

  it("follows the branch chosen once the user has written", async () => {
    const user = userEvent.setup();
    const field = await openPrompt();
    await user.type(field, "Fix");

    await openBranchesFrom(/^Repository/u);
    await user.click(
      await screen.findByRole("option", { name: "origin/next" }),
    );

    await waitFor(() => {
      expect(fetchesAsked()).toEqual([
        { repoId: PLATFORM.id, startRef: null },
        { repoId: PLATFORM.id, startRef: NEXT },
      ]);
    });
  });

  it("asks for nothing when a branch is chosen before the user writes", async () => {
    const user = userEvent.setup();
    await openPrompt();

    await openBranchesFrom(/^Repository/u);
    await user.click(
      await screen.findByRole("option", { name: "origin/next" }),
    );
    await waitFor(() => {
      expect(host.startFrom).toHaveBeenCalledOnce();
    });

    expect(fetchesAsked()).toEqual([]);
  });

  it("says nothing when the host refuses it, and leaves the launch as it is", async () => {
    host.fetchAhead.mockRejectedValue(new Error("no such procedure"));
    const user = userEvent.setup();
    const field = await openPrompt();

    await user.type(field, "Fix");
    await user.click(screen.getByRole("button", { name: /^Launch/u }));

    await waitFor(() => {
      expect(host.create).toHaveBeenCalledOnce();
    });
    expect(host.notify).not.toHaveBeenCalled();
  });
});

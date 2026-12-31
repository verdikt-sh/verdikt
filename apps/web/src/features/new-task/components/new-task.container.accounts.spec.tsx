import type { FlowDetail, FlowSummary, TaskList } from "@repo/sdk";
import type {
  AgentAccountOverview,
  AgentAccountOverviewSnapshot,
} from "@repo/sdk/agent-account";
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
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  account,
  HOME_ACCOUNT,
  overviewOf,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import { CLAUDE, AGENTS } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  CONNECTED_TO_NORTHWIND,
  NORTHWIND_ID,
  SHOWING_NORTHWIND,
} from "~/__tests__/server-state";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewTaskContainer } from "~/features/new-task/new-task.container";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";
import { agentModelsQuery, agentsQuery } from "~/lib/agent-queries";
import {
  flowQuery,
  preferencesQuery,
  repoListQuery,
  serverQuery,
  skillListQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { validateNewTaskSearch } from "~/lib/new-task-search";

const host = vi.hoisted(() => ({
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  change: vi.fn<(input: unknown) => Promise<null>>(),
  add: vi.fn<() => Promise<{ accountId: string }>>(),
  cancelSignIn: vi.fn<(input: unknown) => Promise<null>>(),
  signInChanges: vi.fn<() => Promise<unknown>>(),
  flows: vi.fn<() => Promise<{ flows: FlowSummary[] }>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: { create: (input: unknown) => host.create(input) },
    flow: {
      list: () => host.flows(),
      get: () => Promise.resolve(null),
      prepare: () =>
        Promise.resolve({
          flow: null,
          refused: null,
          missing: [],
          missingAgents: [],
          secrets: [],
          signIns: [],
          questions: [],
          tools: null,
          flowTrusts: [],
        }),
    },
    script: { step: () => Promise.resolve(null) },
    agentAccount: {
      changeSpaceAccount: (input: unknown) => host.change(input),
      add: () => host.add(),
      cancelSignIn: (input: unknown) => host.cancelSignIn(input),
      watchSignIn: () => host.signInChanges(),
    },
  };
  return fakeHost(client as never);
});

vi.mock("~/lib/open-outside", () => ({ openOutside: vi.fn() }));

const PLATFORM = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
  firstName: "ada",
  root: "/code/platform",
  startBranch: null,
};

const SHIP: FlowDetail = {
  id: "personal::ship",
  token: "/ship",
  name: "ship",
  description: null,
  level: "personal",
  repoPath: null,
  stepCount: 0,
  launchAsk: "nothing",
  inputs: [],
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
  deletable: false,
  notReadyIn: [],
  source: null,
  label: "Personal",
  path: "~/.verdikt/flows/ship.yaml",
  modelsAsked: [],
  defaults: { model: null, effort: null, permissions: null, trustTools: false },
  problemDetail: null,
  localChanges: null,
  steps: [],
  agents: [],
};

const NOT_CHOSEN = overviewOf({
  spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: null },
});

async function openAt(
  path: string,
  {
    overview,
    agent = null,
    flow = SHIP,
  }: {
    overview: AgentAccountOverview | null;
    agent?: string | null;
    flow?: FlowDetail;
  },
): Promise<void> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const seed = (queryKey: readonly unknown[], data: unknown): void => {
    queryClient.setQueryData(queryKey, data);
  };
  seed(repoListQuery().queryKey, { repos: [PLATFORM] });
  seed(serverQuery().queryKey, CONNECTED_TO_NORTHWIND);
  seed(preferencesQuery().queryKey, { ...SHOWING_NORTHWIND, agent });
  seed(agentsQuery().queryKey, { agents: AGENTS });
  seed(flowQuery(SHIP.id).queryKey, flow);
  seed(skillListQuery(PLATFORM.id).queryKey, {
    skills: [],
    outranked: [],
    folders: { project: [], personal: [] },
  });
  seed(agentModelsQuery(CLAUDE.id).queryKey, {
    complete: false,
    hooksOff: false,
    models: [
      {
        value: "opus",
        displayName: "Opus",
        description: null,
        effortLevels: ["high"],
        supportsFastMode: false,
        isDefault: false,
        disabled: false,
        version: null,
        older: false,
        resolvedModel: null,
      },
    ],
  });
  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  if (overview !== null) {
    queryClient.setQueryData<AgentAccountOverviewSnapshot>(
      agentAccountsQuery().queryKey,
      { overview, next: 1 },
    );
  }
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="actions" />
          </header>
          <ToasterMount />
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
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: /^Launch/u });
}

async function openNewTask(
  overview: AgentAccountOverview | null,
  agent: string | null = null,
) {
  await openAt("/new-task?flow=none", { overview, agent });
  const prompt = await screen.findByRole("textbox", { name: "Prompt" });
  fireEvent.change(prompt, { target: { value: "Export the orders" } });
  return { prompt };
}

async function launch(): Promise<void> {
  await userEvent.click(screen.getByRole("button", { name: /^Launch/u }));
}

function question(): Promise<HTMLElement> {
  return screen.findByRole("dialog", {
    name: "Which Claude account for Northwind?",
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.create.mockReset().mockResolvedValue({ flowStep: null });
  host.change.mockReset().mockResolvedValue(null);
  host.add.mockReset().mockResolvedValue({ accountId: "globex" });
  host.cancelSignIn.mockReset().mockResolvedValue(null);
  host.flows.mockReset().mockResolvedValue({ flows: [SHIP] });
  host.signInChanges.mockReset().mockReturnValue(new Promise(() => undefined));
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("names the account of the space in the header, and leads to where it changes", async () => {
  await openNewTask(overviewOf());

  const label = await screen.findByRole("link", {
    name: "Claude account: robin@acme.example.com",
  });
  expect(label).toHaveAttribute("href", "/settings/agents#space-accounts");
});

it("says before the launch that the account is signed out, and launches all the same", async () => {
  await openNewTask(
    overviewOf({
      accounts: [HOME_ACCOUNT, account({ state: "signed-out" })],
    }),
  );

  expect(
    await screen.findByRole("link", {
      name: "Claude account: robin@acme.example.com, signed out",
    }),
  ).toBeVisible();
  await launch();

  await waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
});

it.each([
  ["it knows no account", null],
  [
    "a single account is listed",
    overviewOf({
      accounts: [HOME_ACCOUNT],
      spaces: { personal: null, [NORTHWIND_ID]: null },
    }),
  ],
])("asks and shows nothing about accounts when %s", async (_, overview) => {
  await openNewTask(overview);

  expect(
    screen.queryByRole("link", { name: /Claude account/u }),
  ).not.toBeInTheDocument();
  await launch();

  await waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks which account at the first launch, with none preselected, then launches", async () => {
  await openNewTask(NOT_CHOSEN);
  expect(
    await screen.findByRole("link", { name: "Claude account: No account yet" }),
  ).toBeVisible();

  await launch();

  const dialog = await question();
  expect(host.create).not.toHaveBeenCalled();
  for (const radio of within(dialog).getAllByRole("radio")) {
    expect(radio).not.toBeChecked();
  }
  const go = within(dialog).getByRole("button", { name: /^Launch/u });
  expect(go).toBeDisabled();
  await userEvent.click(
    within(dialog).getByRole("radio", { name: "robin@acme.example.com" }),
  );
  await userEvent.click(go);

  await waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(host.change).toHaveBeenCalledExactlyOnceWith({
    spaceId: NORTHWIND_ID,
    accountId: WORK_ACCOUNT.id,
    running: "keep",
  });
  expect(host.change.mock.invocationCallOrder[0]).toBeLessThan(
    host.create.mock.invocationCallOrder[0] ?? 0,
  );
});

it("gives the prompt back when the question is left", async () => {
  const { prompt } = await openNewTask(NOT_CHOSEN);
  await launch();

  await userEvent.click(
    within(await question()).getByRole("button", { name: "Cancel" }),
  );

  await waitFor(() => {
    expect(prompt).toHaveValue("Export the orders");
  });
  expect(host.change).not.toHaveBeenCalled();
  expect(host.create).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: /^Launch/u })).toBeEnabled();
});

it("launches nothing when the choice could not be saved", async () => {
  host.change.mockRejectedValue(new Error("refused"));
  const { prompt } = await openNewTask(NOT_CHOSEN);
  await launch();
  await userEvent.click(
    within(await question()).getByRole("radio", { name: "robin@example.com" }),
  );
  await userEvent.click(
    within(await question()).getByRole("button", { name: /^Launch/u }),
  );

  expect(await screen.findByText("Couldn't save your change")).toBeVisible();
  expect(prompt).toHaveValue("Export the orders");
  expect(host.create).not.toHaveBeenCalled();
});

it("adds an account from the question, and picks it once it is signed in", async () => {
  const signedIn = Promise.withResolvers<{
    kind: "signed-in";
    accountId: string;
    email: string;
  }>();
  async function* told() {
    yield await signedIn.promise;
  }
  host.signInChanges.mockResolvedValue(told());
  await openNewTask(NOT_CHOSEN);
  await launch();
  const dialog = await question();

  await userEvent.click(
    within(dialog).getByRole("button", { name: "Add another account" }),
  );
  expect(
    within(dialog).getByRole("group", { name: "New account" }),
  ).toBeVisible();
  signedIn.resolve({
    kind: "signed-in",
    accountId: "globex",
    email: "robin@globex.example.com",
  });

  expect(
    await within(dialog).findByRole("radio", {
      name: "robin@globex.example.com",
    }),
  ).toBeChecked();
  expect(
    within(dialog).getByRole("button", { name: /^Launch/u }),
  ).toBeEnabled();
});

it("stops the sign-in it started when it is left", async () => {
  await openNewTask(NOT_CHOSEN);
  await launch();
  const dialog = await question();
  await userEvent.click(
    within(dialog).getByRole("button", { name: "Add another account" }),
  );
  await waitFor(() => {
    expect(host.signInChanges).toHaveBeenCalledOnce();
  });

  await userEvent.keyboard("{Escape}");

  await waitFor(() => {
    expect(host.cancelSignIn).toHaveBeenCalledExactlyOnceWith({
      accountId: "globex",
    });
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks for no account when the chosen agent has none", async () => {
  await openNewTask(NOT_CHOSEN, "codex");

  await launch();

  await waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("names no account while the chosen agent has none", async () => {
  await openNewTask(overviewOf(), "codex");

  expect(
    screen.queryByRole("link", { name: /account:/u }),
  ).not.toBeInTheDocument();
});

it.each([
  ["all its steps run with an agent that has none", ["codex", "grok"]],
  ["no agent plays its steps", []],
])("names and asks for no account for a flow when %s", async (_, agents) => {
  await openAt(`/new-task?flow=${SHIP.id}`, {
    overview: NOT_CHOSEN,
    flow: { ...SHIP, agents },
  });

  expect(
    screen.queryByRole("link", { name: /account:/u }),
  ).not.toBeInTheDocument();
  await launch();

  await waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("names and asks for the Claude account of a flow with a step on Claude", async () => {
  await openAt(`/new-task?flow=${SHIP.id}`, {
    overview: NOT_CHOSEN,
    agent: "codex",
    flow: { ...SHIP, agents: ["codex", "claude"] },
  });

  expect(
    await screen.findByRole("link", {
      name: "Claude account: No account yet",
    }),
  ).toBeVisible();
  await launch();

  expect(await question()).toBeVisible();
  expect(host.create).not.toHaveBeenCalled();
});

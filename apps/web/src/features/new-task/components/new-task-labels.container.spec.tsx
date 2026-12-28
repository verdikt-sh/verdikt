import type {
  AgentModel,
  FlowDetail,
  FlowSummary,
  Preferences,
} from "@repo/sdk";
import type { ShortcutFired } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useParams,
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

import { CLAUDE } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { resetStores } from "~/__tests__/resettable-stores";
import { TitleDetails } from "~/components/app-shell/title-details";
import { TooltipProvider } from "~/components/ui/tooltip";
import { LabelDialogContainer } from "~/features/labels/label-dialog.container";
import { NewTaskContainer } from "~/features/new-task/new-task.container";
import { agentModelsQuery } from "~/lib/agent-queries";
import {
  flowListQuery,
  flowQuery,
  preferencesQuery,
  repoListQuery,
  skillListQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { validateNewTaskSearch } from "~/lib/new-task-search";

const host = vi.hoisted(() => ({
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  pending: vi.fn<() => Promise<never>>(),
  typingReady: vi.fn<() => void>(),
  shortcuts: new Set<(fired: ShortcutFired) => void>(),
}));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    server: { get: () => Promise.resolve({ connections: [], shown: null }) },
    task: { list: () => host.pending(), create: host.create },
    repo: { list: () => host.pending() },
    preference: { get: () => host.pending() },
    skill: { list: () => host.pending() },
    label: {
      tasks: () => Promise.resolve({ tasks: [] }),
      used: () =>
        Promise.resolve({
          labels: [
            { label: { key: "client", value: "acme" }, tasks: 2 },
            { label: { key: "client", value: "nova" }, tasks: 1 },
          ],
          renamed: [],
        }),
    },
    flow: {
      list: () => host.pending(),
      get: () => host.pending(),
      prepare: () =>
        Promise.resolve({
          flow: null,
          refused: null,
          missing: [],
          missingAgents: [],
          secrets: [],
          tools: null,
          signIns: [],
          flowTrusts: [],
          questions: [],
        }),
    },
    agentProvider: { find: () => host.pending(), models: () => host.pending() },
  };
  return fakeHost(client as never, {
    typingReady: host.typingReady,
    onShortcut: (listener: (fired: ShortcutFired) => void) => {
      host.shortcuts.add(listener);
      return () => {
        host.shortcuts.delete(listener);
      };
    },
  });
});

const REPO = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
  firstName: "ada",
  root: "/code/platform",
  startBranch: null,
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
const OPUS: AgentModel = {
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
};

const SHIP: FlowSummary = {
  id: "project:/code/platform:ship",
  token: "/ship",
  name: "ship",
  description: "Plan, then build.",
  level: "project",
  repoPath: "/code/platform",
  stepCount: 1,
  launchAsk: "nothing",
  inputs: [],
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
};
const SHIP_DETAIL: FlowDetail = {
  ...SHIP,
  deletable: false,
  notReadyIn: [],
  source: null,
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  modelsAsked: [],
  defaults: { model: null, effort: null, permissions: null, trustTools: false },
  agents: ["claude"],
  problemDetail: null,
  localChanges: null,
  steps: [],
};
const FROM_FORM = `/new-task?${new URLSearchParams({ flow: SHIP.id }).toString()}`;
const FROM_LIST = `/new-task?${new URLSearchParams({ pick: SHIP.id }).toString()}`;

beforeEach(() => {
  resetStores();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = () => undefined;
  host.create.mockReset().mockReturnValue(new Promise(() => undefined));
  host.pending.mockReturnValue(new Promise(() => undefined));
  host.typingReady.mockReset();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function TaskPage() {
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? "",
  });
  return (
    <>
      <h1>Session</h1>
      <TitleDetails taskId={taskId} />
    </>
  );
}

function Shell() {
  return (
    <TooltipProvider>
      <Outlet />
      <LabelDialogContainer appOpen />
    </TooltipProvider>
  );
}

async function openNewTaskAt(
  at: string,
  given: Partial<Pick<FlowSummary, "launchAsk" | "inputs" | "labels">> = {},
): Promise<{ go: (to: string) => Promise<void> }> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(repoListQuery().queryKey, { repos: [REPO] });
  queryClient.setQueryData(preferencesQuery().queryKey, PREFERENCES);
  queryClient.setQueryData(skillListQuery(REPO.id).queryKey, {
    skills: [],
    outranked: [],
    folders: { project: [], personal: [] },
  });
  queryClient.setQueryData(agentModelsQuery(CLAUDE.id).queryKey, {
    models: [OPUS],
    complete: true,
    hooksOff: false,
  });
  queryClient.setQueryData(flowListQuery(REPO.id).queryKey, {
    flows: [{ ...SHIP, ...given }],
  });
  const detail: FlowDetail = { ...SHIP_DETAIL, ...given };
  queryClient.setQueryData(flowQuery(SHIP.id).queryKey, detail);
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  const rootRoute = createRootRoute({ component: Shell });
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
        component: TaskPage,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("group", { name: "Labels" });
  return {
    go: async (to) => {
      await act(() => router.navigate({ href: to }));
    },
  };
}

async function openNewTask(): Promise<void> {
  await openNewTaskAt("/new-task?flow=none");
  const prompt = await screen.findByRole("textbox", { name: "Prompt" });
  fireEvent.change(prompt, { target: { value: "Fix the login" } });
}

function pressLabelShortcut(): void {
  act(() => {
    for (const listener of host.shortcuts) {
      listener({ id: "label-task", index: 0 });
    }
  });
}

async function addLabel(text: string): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: "Add a label" }));
  const field = await screen.findByRole("combobox", {
    name: "Labels of the new task",
  });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
}

function launch(): void {
  fireEvent.click(screen.getByRole("button", { name: /^Launch/u }));
}

function chips(): (string | null)[] {
  return within(screen.getByRole("group", { name: "Labels" }))
    .queryAllByText("Label")
    .map(({ parentElement }) => parentElement?.textContent ?? null);
}

it("sends the labels with the task, whose page shows them before the host answers", async () => {
  await openNewTask();
  await addLabel("client=acme");
  await addLabel("urgent");
  expect(chips()).toEqual(["Label clientacme", "Label urgent"]);

  launch();

  await screen.findByRole("heading", { name: "Session" });
  expect(chips()).toEqual(["Label clientacme", "Label urgent"]);
  expect(host.create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      labels: [
        { key: "client", value: "acme" },
        { key: "urgent", value: null },
      ],
    }),
  );
});

it("keeps the labels and the prompt of a start that failed", async () => {
  host.create.mockRejectedValue(new Error("refused"));
  await openNewTask();
  await addLabel("client=acme");

  launch();

  await waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  expect(await screen.findByRole("textbox", { name: "Prompt" })).toHaveValue(
    "Fix the login",
  );
  expect(chips()).toEqual(["Label clientacme"]);
});

it("opens the picker with its shortcut, and holds the keys until its field has the focus", async () => {
  await openNewTask();

  pressLabelShortcut();

  expect(
    await screen.findByRole("combobox", { name: "Labels of the new task" }),
  ).toHaveFocus();
  expect(host.typingReady).toHaveBeenCalledOnce();
});

it("changes a label of the draft from its chip, then removes it", async () => {
  await openNewTask();
  await addLabel("client=acme");

  fireEvent.keyDown(screen.getByRole("button", { name: /acme/u }), {
    key: "Enter",
  });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "nova" }));
  await waitFor(() => {
    expect(chips()).toEqual(["Label clientnova"]);
  });

  fireEvent.keyDown(screen.getByRole("button", { name: /nova/u }), {
    key: "Enter",
  });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
  await waitFor(() => {
    expect(chips()).toEqual([]);
  });
  expect(screen.getByRole("button", { name: "Add a label" })).toHaveFocus();
});

it.each([
  { place: "its form", at: FROM_FORM, asks: "text" as const },
  { place: "the list", at: FROM_LIST, asks: "nothing" as const },
])(
  "sends the labels of a flow started from $place, then forgets them",
  async ({ at, asks }) => {
    host.create.mockResolvedValue({ flowStep: null });
    const { go } = await openNewTaskAt(at, { launchAsk: asks });
    if (asks === "text") {
      fireEvent.change(
        screen.getByRole("textbox", { name: /What should it work on/u }),
        { target: { value: "ACME-12" } },
      );
    }
    await addLabel("client=acme");

    launch();

    await screen.findByRole("heading", { name: "Session" });
    expect(host.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        labels: [{ key: "client", value: "acme" }],
      }),
    );
    await go(at);
    await screen.findByRole("group", { name: "Labels" });
    await waitFor(() => {
      expect(chips()).toEqual([]);
    });
  },
);

it.each([
  { place: "its form", at: FROM_FORM },
  { place: "the list", at: FROM_LIST },
])(
  "keeps the labels of a flow whose start from $place was refused",
  async ({ at }) => {
    const refused = Promise.withResolvers<never>();
    host.create.mockReturnValue(refused.promise);
    await openNewTaskAt(at);
    await addLabel("client=acme");

    launch();
    await screen.findByRole("heading", { name: "Session" });
    refused.reject(new Error("refused"));

    await screen.findByRole("button", { name: /^Launch/u });
    expect(chips()).toEqual(["Label clientacme"]);
  },
);

describe("the labels a flow sets", () => {
  const CLIENT_INPUT: FlowSummary["inputs"][number] = {
    name: "client",
    types: ["text"],
    required: false,
    default: null,
    label: "Client",
    description: null,
    options: [],
    many: false,
    min: null,
    max: null,
    items: null,
    secret: false,
    suggests: false,
    strict: false,
    budget: null,
  };
  const REPORT = {
    launchAsk: "inputs",
    inputs: [CLIENT_INPUT],
    labels: [{ key: "client", value: { kind: "input", name: "client" } }],
  } satisfies Partial<FlowSummary>;

  async function openField(): Promise<HTMLElement> {
    await openNewTaskAt(FROM_FORM, REPORT);
    const field = screen.getByRole("combobox", { name: /^Client/u });
    fireEvent.click(field);
    await screen.findByRole("option", { name: "nova" });
    return field;
  }

  it("offers the clients already used in the field, where Enter chooses and a second Enter launches", async () => {
    const field = await openField();

    fireEvent.change(field, { target: { value: "nov" } });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    const choosing = fireEvent.keyDown(field, { key: "Enter" });

    expect(choosing).toBe(false);
    expect(field).toHaveValue("nova");
    expect(chips()).toEqual(["Label clientnova"]);
    expect(host.create).not.toHaveBeenCalled();

    const launching = fireEvent.keyDown(field, { key: "Enter" });
    expect(launching).toBe(true);
    fireEvent.submit(screen.getByRole("form"));

    await waitFor(() => {
      expect(host.create).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ inputs: { client: "nova" }, labels: [] }),
      );
    });
  });

  it("says a client is new, and takes it", async () => {
    const field = await openField();
    expect(
      screen.getByText("Sets the label client of the task."),
    ).toBeVisible();

    fireEvent.change(field, { target: { value: "zeta" } });

    expect(screen.getByText("New client: no task has it yet.")).toBeVisible();
    expect(chips()).toEqual(["Label clientzeta"]);
  });

  it("leaves the key of the flow out of the picker, and says where to change it", async () => {
    await openNewTaskAt(FROM_FORM, REPORT);
    pressLabelShortcut();
    const picker = await screen.findByRole("combobox", {
      name: "Labels of the new task",
    });

    fireEvent.change(picker, { target: { value: "client=zeta" } });

    expect(await screen.findByRole("status")).toHaveTextContent(
      "The flow already sets client. Change it in the Client field.",
    );
  });

  it("says which step will find a label", async () => {
    await openNewTaskAt(FROM_LIST, {
      labels: [
        {
          key: "client",
          value: { kind: "output", step: "identify", key: "client" },
        },
      ],
    });

    expect(chips()).toEqual(["Label clientfound by identify"]);
  });
});

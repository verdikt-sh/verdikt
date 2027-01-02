import { AsyncIteratorClass, ORPCError } from "@orpc/client";
import type {
  Automation,
  AutomationDetail,
  AutomationErrors,
  AutomationSaved,
  CreateAutomationInput,
  FlowEntry,
  FlowGroups,
  ListOccurrencesInput,
  OccurrencePage,
  Preferences,
  SchedulePreview,
  Server,
  ServerConnection,
  PreparedStart,
  UpdateAutomationInput,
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
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { INSTALLATION } from "~/__tests__/agents";
import { automation, occurrence } from "~/__tests__/automations";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { useAutomationFeed } from "~/api/automation.queries";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { AutomationHistoryContainer } from "~/features/automations/automation-history.container";
import { AutomationsListContainer } from "~/features/automations/automations-list.container";
import { EditAutomationContainer } from "~/features/automations/edit-automation.container";
import { FlowAutomationsContainer } from "~/features/automations/flow-automations.container";
import { NewAutomationContainer } from "~/features/automations/new-automation.container";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<{ automations: Automation[] }>>(),
  get: vi.fn<() => Promise<{ automation: AutomationDetail | null }>>(),
  create: vi.fn<(input: CreateAutomationInput) => Promise<AutomationSaved>>(),
  update: vi.fn<(input: UpdateAutomationInput) => Promise<AutomationSaved>>(),
  turn: vi.fn<
    (input: { id: string; enabled: boolean }) => Promise<{ automation: null }>
  >(),
  remove: vi.fn<(input: { id: string }) => Promise<{ id: string }>>(),
  runNow: vi.fn<(input: { id: string }) => Promise<{ occurrence: null }>>(),
  occurrences:
    vi.fn<(input: ListOccurrencesInput) => Promise<OccurrencePage>>(),
  preview: vi.fn<(input: { cron: string }) => Promise<SchedulePreview>>(),
  flowAsks: vi.fn<() => Promise<{ step: number | null }>>(),
  prepare: vi.fn<(input: object) => Promise<PreparedStart>>(),
  server: vi.fn<() => Promise<Server>>(),
  changes:
    vi.fn<() => Promise<{ automationId: string; archivedTaskIds: string[] }>>(),
  trust: vi.fn<() => Promise<{ trusted: number }>>(),
  flow: vi.fn<() => Promise<null>>(),
  found: vi.fn<(agent: string) => boolean>(),
  groups: vi.fn<() => Promise<FlowGroups>>(),
  skills: vi.fn<(agent: string) => string[]>(),
  notice: vi.fn<(code: string, values?: object) => void>(),
  action: vi.fn<(code: string, options: { onAction: () => void }) => void>(),
}));

vi.mock("~/lib/notify", async (original) => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    ...(await original<object>()),
    notifyFailure: failureNoticeOn(host.notice),
    notifyWithAction: host.action,
  };
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    automation: {
      list: () => host.list(),
      get: () => host.get(),
      create: (input) => host.create(input),
      update: (input) => host.update(input),
      turn: (input) => host.turn(input),
      remove: (input) => host.remove(input),
      runNow: (input) => host.runNow(input),
      occurrences: (input) => host.occurrences(input),
      preview: (input) => host.preview(input),
      flowAsks: () => host.flowAsks(),
      watchChanges: () =>
        Promise.resolve(
          new AsyncIteratorClass(
            async () => ({ done: false, value: await host.changes() }),
            () => Promise.resolve(),
          ),
        ),
    },
    server: {
      get: () => host.server(),
    },
    preference: { get: () => Promise.resolve(PREFERENCES) },
    flow: {
      groups: () => host.groups(),
      get: () => host.flow(),
      prepare: (input) => host.prepare(input),
      trust: () => host.trust(),
    },
    skill: {
      list: ({ agent }) =>
        Promise.resolve({
          skills: host
            .skills(agent ?? "claude")
            .map((name) => ({ name, description: null, level: "project" })),
          outranked: [],
          folders: { project: [], personal: [] },
        }),
    },
    repo: {
      list: () => Promise.resolve({ repos: [REPO] }),
      branches: () => Promise.resolve({ branches: [], failure: null }),
    },
    agentProvider: {
      find: ({ agent }) =>
        Promise.resolve({
          installation: host.found(agent) ? INSTALLATION : null,
        }),
      models: () =>
        Promise.resolve({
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
        }),
    },
  });
});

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
  notificationSound: true,
  keepAwake: false,
  reportWriter: "agent",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  shortcuts: {},
  currentOrganisation: null,
};

const ORG = "00000000-0000-4000-8000-0000000000c1";

const NORTHWIND: ServerConnection = {
  orgId: ORG,
  organisation: { name: "Northwind" },
  server: { origin: "https://northwind.test", host: "northwind.test" },
  account: { email: "ada@northwind.test", role: "member", name: "Ada" },
  link: "reachable",
  incompatibility: null,
  copiesConversations: null,
  deletesConversations: null,
  membersReadInsights: null,
};

const NOW = new Date(2026, 11, 26, 9, 12);

const CLIENT_REPORT = automation();

const ID = CLIENT_REPORT.id;

const ROOT = "/code/client-reports";

const FLOW_ID = `project:${ROOT}:client-report`;

const REPO = {
  id: "00000000-0000-4000-8000-0000000000b1",
  name: "client-reports",
  firstName: "ada",
  root: ROOT,
  startBranch: { ref: "main", name: "main" },
};

const PLAIN_INPUT: FlowEntry["inputs"][number] = {
  name: "client",
  types: ["choice"],
  required: true,
  default: null,
  label: "Client",
  description: "Whose report to write",
  options: ["acme", "nova"],
  many: false,
  min: null,
  max: null,
  suggests: false,
  strict: true,
  secret: false,
  items: null,
  budget: null,
};

const FLOW: FlowEntry = {
  id: FLOW_ID,
  token: "/client-report",
  name: "client-report",
  description: null,
  level: "project",
  repoPath: ROOT,
  stepCount: 5,
  inputCount: 1,
  chain: [],
  extension: ".yaml",
  notReadyIn: [],
  launchAsk: "inputs",
  inputs: [
    PLAIN_INPUT,
    {
      ...PLAIN_INPUT,
      name: "token",
      types: ["text"],
      label: "Token",
      description: null,
      options: [],
      strict: false,
      secret: true,
    },
  ],
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
};

const GROUPS: FlowGroups = {
  groups: [
    {
      kind: "project",
      repoPath: ROOT,
      label: "client-reports",
      path: ".verdikt/flows/",
      baseRefMissing: false,
      flows: [FLOW],
    },
  ],
};

const NOTHING_TO_ASK: PreparedStart = {
  permissionMode: null,
  flow: null,
  refused: null,
  missing: [],
  missingAgents: [],
  secrets: [],
  signIns: [],
  questions: [],
  tools: null,
  flowTrusts: [],
};

const NO_ERRORS: AutomationErrors = {
  name: null,
  repo: null,
  flow: null,
  flowProblem: null,
  launchText: null,
  inputs: [],
  secrets: null,
  tool: null,
  cron: null,
};

const WEEK_PAUSE: Automation["pause"] = {
  reason: "input-missing",
  inputs: [{ name: "client", label: "Client", kind: "missing" }],
  problem: null,
};

let nearTheEnd: (() => void) | null = null;

class ManualIntersectionObserver {
  public constructor(
    private readonly told: (entries: { isIntersecting: boolean }[]) => void,
  ) {}

  public observe(): void {
    nearTheEnd = () => {
      this.told([{ isIntersecting: true }]);
    };
  }

  public disconnect(): void {
    nearTheEnd = null;
  }
}

function detailOf(
  changes: Partial<Automation> = {},
  more: Partial<AutomationDetail> = {},
): AutomationDetail {
  return {
    automation: automation(changes),
    launchText: null,
    agent: null,
    inputs: { client: "acme" },
    secretInputs: [{ name: "token", kept: true }],
    needsEvent: false,
    askedEvents: [],
    queued: [],
    ...more,
  };
}

function runsOn(
  days: readonly number[],
  more: Partial<OccurrencePage> = {},
): OccurrencePage {
  return {
    occurrences: days.map((day) =>
      occurrence({
        id: `00000000-0000-4000-8000-0000000001${String(day).padStart(2, "0")}`,
        namedAt: new Date(2026, 11, day, 8).toISOString(),
      }),
    ),
    total: days.length,
    next: null,
    ...more,
  };
}

function shown(changes: Partial<Automation> = {}): void {
  host.list.mockResolvedValue({ automations: [automation(changes)] });
  host.get.mockResolvedValue({ automation: detailOf(changes) });
}

function Feed() {
  useAutomationFeed();
  return null;
}

function openAt(path: string) {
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
  const page = <Path extends string>(
    to: Path,
    component: () => React.ReactNode,
  ) => createRoute({ getParentRoute: () => appRoute, path: to, component });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([
        page("/automations/", AutomationsListContainer),
        page("/automations/new", NewAutomationContainer),
        page("/automations/$automationId", AutomationHistoryContainer),
        page(
          "/automations/$automationId_/edit",
          EditAutomationContainer,
        ).update({
          id: "/automations/$automationId_/edit",
          path: "/automations/$automationId/edit",
        } as never),
        page("/flows/$flowId", FlowAutomationsContainer),
        page("/tasks/$taskId", () => null),
        page("/archived", () => null),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Feed />
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    go: (href: string) =>
      act(async () => {
        await router.navigate({ href });
      }),
    pathname: () => router.state.location.pathname,
    search: () => router.state.location.search,
  };
}

function rows(): (string | null)[] {
  return screen.getAllByRole("listitem").map((row) => row.textContent);
}

beforeEach(() => {
  vi.setSystemTime(NOW);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.stubGlobal("IntersectionObserver", ManualIntersectionObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
  for (const mock of Object.values(host)) mock.mockReset();
  shown();
  host.flow.mockResolvedValue(null);
  host.found.mockImplementation((agent) => agent === "claude");
  host.server.mockResolvedValue({ connections: [], shown: null });
  host.changes.mockReturnValue(new Promise(() => undefined));
  host.groups.mockResolvedValue(GROUPS);
  host.skills.mockReturnValue([]);
  host.flowAsks.mockResolvedValue({ step: null });
  host.prepare.mockResolvedValue(NOTHING_TO_ASK);
  host.trust.mockResolvedValue({ trusted: 1 });
  host.occurrences.mockResolvedValue(runsOn([]));
  host.preview.mockImplementation(({ cron }) =>
    Promise.resolve(
      cron.split(" ").length === 5
        ? { problem: null, next: [new Date(2026, 11, 28, 8).toISOString()] }
        : {
            problem: {
              reason: "fields",
              part: null,
              value: cron,
            },
            next: [],
          },
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("says what an automation is when there is none, and leads to the form", async () => {
  host.list.mockResolvedValue({ automations: [] });
  const at = openAt("/automations");

  expect(await screen.findByText("No automations yet")).toBeVisible();
  await userEvent.click(screen.getByRole("link", { name: "New automation" }));

  expect(at.pathname()).toBe("/automations/new");
});

it("lists each automation with its flow, when it runs, its last run and the next one", async () => {
  shown({
    lastRun: occurrence({ status: "waiting", question: "Is it right?" }),
  });
  openAt("/automations");

  const row = await screen.findByRole("listitem");
  expect(row).toHaveTextContent("Client report");
  expect(row).toHaveTextContent("/client-report");
  expect(row).toHaveTextContent("Weekdays at 08:00");
  expect(row).toHaveTextContent("Yesterday, waits for you");
  expect(row).toHaveTextContent("Mon 28 Dec 08:00");
  expect(
    within(row).getByRole("switch", { name: "Client report" }),
  ).toBeChecked();
});

it("turns an automation off at once, and back on when the host refuses", async () => {
  const answer = Promise.withResolvers<{ automation: null }>();
  host.turn.mockReturnValue(answer.promise);
  openAt("/automations");
  const toggle = await screen.findByRole("switch", { name: "Client report" });

  await userEvent.click(toggle);

  expect(toggle).not.toBeChecked();
  expect(screen.getByRole("listitem")).toHaveTextContent("Off");
  expect(host.turn).toHaveBeenCalledWith({ id: ID, enabled: false });
  answer.reject(new Error("no"));
  await waitFor(() => {
    expect(host.notice).toHaveBeenCalledWith("AUTOMATION.NOT_TURNED_OFF", {
      name: "Client report",
    });
  });
  expect(toggle).toBeChecked();
});

it("says what a paused automation needs, and its switch does nothing", async () => {
  shown({ pause: WEEK_PAUSE, nextRunAt: null });
  openAt("/automations");

  const toggle = await screen.findByRole("switch", { name: "Client report" });
  expect(screen.getByRole("listitem")).toHaveTextContent("Needs Client");
  expect(toggle).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(toggle);

  expect(host.turn).not.toHaveBeenCalled();
});

it("offers to read the list again when it could not be loaded", async () => {
  host.list.mockRejectedValueOnce(new Error("no"));
  openAt("/automations");

  await userEvent.click(
    await screen.findByRole("button", { name: "Try again" }),
  );

  expect(await screen.findByRole("listitem")).toBeVisible();
});

it("creates an automation at once, in the list, before the host answers", async () => {
  host.list.mockResolvedValue({ automations: [] });
  const answer = Promise.withResolvers<AutomationSaved>();
  host.create.mockReturnValue(answer.promise);
  const at = openAt("/automations");
  await screen.findByText("No automations yet");
  await at.go(`/automations/new?flow=${encodeURIComponent(FLOW_ID)}`);

  await userEvent.click(await screen.findByRole("radio", { name: "acme" }));
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue(
    "Client report",
  );
  expect(
    screen.getByText(
      "Each run is a task named Client report · 2026-12-28 08h00m",
    ),
  ).toBeVisible();
  await userEvent.type(screen.getByLabelText(/^Token/u), "s3cret");
  await userEvent.click(screen.getByRole("button", { name: "Create" }));

  await waitFor(() => {
    expect(at.pathname()).toBe("/automations");
  });
  expect(await screen.findByRole("listitem")).toHaveTextContent(
    "Client report",
  );
  expect(host.create).toHaveBeenCalledWith({
    orgId: null,
    name: "Client report",
    flow: { level: "project", name: "client-report" },
    repoId: REPO.id,
    launchText: null,
    inputs: { client: "acme", token: "s3cret" },
    starts: { kind: "schedule", cron: "0 8 * * 1-5" },
  });
});

it("shows no agent to choose while one agent alone is found", async () => {
  openAt("/automations/new");

  await screen.findByRole("textbox", { name: "Name" });
  expect(
    screen.queryByRole("group", { name: "Runs with" }),
  ).not.toBeInTheDocument();
});

it("keeps the agent it is given, with its choices, and leaves an untouched one out", async () => {
  host.found.mockReturnValue(true);
  host.update.mockResolvedValue({ automation: detailOf(), errors: null });
  openAt(`/automations/${ID}/edit`);
  const group = await screen.findByRole("group", { name: "Runs with" });

  await userEvent.click(
    await within(group).findByRole("button", { name: /^Agent: Claude/u }),
  );
  await userEvent.click(
    await screen.findByRole("menuitemradio", { name: /^Codex/u }),
  );
  expect(
    await within(group).findByRole("button", { name: /^Agent: Codex/u }),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));

  const agent = {
    id: "codex",
    model: "default",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  };
  await waitFor(() => {
    expect(host.update).toHaveBeenCalledWith(
      expect.objectContaining({ agent }),
    );
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({ stepsAgent: "codex", model: "default" }),
  );
});

it("lists the skills of the agent it runs with, and calls the ones already written its way", async () => {
  host.found.mockReturnValue(true);
  host.skills.mockImplementation((agent) =>
    agent === "codex" ? ["tdd", "deploy"] : ["tdd"],
  );
  host.groups.mockResolvedValue({
    groups: GROUPS.groups.map((group) => ({
      ...group,
      flows: [
        {
          ...FLOW,
          inputs: [
            { ...PLAIN_INPUT, types: ["prompt"], options: [], strict: false },
          ],
        },
      ],
    })),
  });
  host.get.mockResolvedValue({
    automation: detailOf(
      {},
      { inputs: { client: "use /tdd" }, secretInputs: [] },
    ),
  });
  openAt(`/automations/${ID}/edit`);
  const field = await screen.findByRole("textbox", { name: /^Client/u });
  await waitFor(() => {
    expect(host.skills).toHaveBeenCalledWith("claude");
  });
  const group = await screen.findByRole("group", { name: "Runs with" });

  await userEvent.click(
    await within(group).findByRole("button", { name: /^Agent: Claude/u }),
  );
  await userEvent.click(
    await screen.findByRole("menuitemradio", { name: /^Codex/u }),
  );
  expect(field).toHaveValue("use $tdd");
  await userEvent.type(field, " $dep");

  expect(
    await screen.findByRole("option", { name: /^\$deploy/u }),
  ).toBeVisible();
});

it("says plainly that the agent of an automation is not on this device", async () => {
  host.get.mockResolvedValue({
    automation: detailOf(
      {},
      {
        agent: {
          id: "codex",
          model: "gpt-5",
          effort: "high",
          permissionMode: "ask",
          fastMode: false,
        },
      },
    ),
  });
  openAt(`/automations/${ID}/edit`);

  expect(
    await screen.findByText(
      "Needs Codex, which is not installed on this device.",
    ),
  ).toBeVisible();
});

it("keeps the tool that starts an automation through an edit, and names it on its page", async () => {
  const starts: Automation["starts"] = {
    kind: "tool",
    tool: { level: "personal", name: "ready-tickets" },
    values: { team: "platform" },
    whose: { kind: "chosen", people: ["u1"] },
    fills: { inputs: {}, launchText: null },
    everyMinutes: 5,
  };
  const id = "00000000-0000-4000-8000-000000000002";
  const triggered = { id, starts, nextRunAt: null };
  shown(triggered);
  host.update.mockResolvedValue({
    automation: detailOf(triggered),
    errors: null,
  });
  const at = openAt(`/automations/${id}/edit`);

  expect(await screen.findByText("ready-tickets")).toBeVisible();
  expect(
    screen.queryByRole("textbox", { name: "Cron" }),
  ).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => {
    expect(host.update).toHaveBeenCalledWith(
      expect.objectContaining({ starts }),
    );
  });
  await waitFor(() => {
    expect(at.pathname()).toBe(`/automations/${id}`);
  });
  expect(await screen.findByText("ready-tickets")).toBeVisible();
  expect(host.preview).not.toHaveBeenCalled();
});

it("takes a refused automation out of the list, and the notice opens the form as it was", async () => {
  host.list.mockResolvedValue({ automations: [] });
  host.create.mockResolvedValue({
    automation: null,
    errors: { ...NO_ERRORS, secrets: "not-kept" },
  });
  const at = openAt(`/automations/new?flow=${encodeURIComponent(FLOW_ID)}`);
  await userEvent.click(await screen.findByRole("radio", { name: "nova" }));
  await userEvent.type(screen.getByLabelText(/^Token/u), "s3cret");
  await userEvent.click(screen.getByRole("button", { name: "Create" }));

  await waitFor(() => {
    expect(host.action).toHaveBeenCalledWith(
      "AUTOMATION.NOT_CREATED",
      expect.anything(),
    );
  });
  expect(await screen.findByText("No automations yet")).toBeVisible();
  act(() => {
    host.action.mock.calls[0]?.[1].onAction();
  });

  expect(await screen.findByRole("radio", { name: "nova" })).toBeChecked();
  expect(at.pathname()).toBe("/automations/new");
  expect(
    screen.getByText(
      "The Keychain did not keep the secret values. Unlock it, then save again.",
    ),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
});

it("says what is missing and does not send the form", async () => {
  openAt(`/automations/new?flow=${encodeURIComponent(FLOW_ID)}`);

  await userEvent.click(await screen.findByRole("button", { name: "Create" }));

  expect(await screen.findByRole("radio", { name: "acme" })).toHaveFocus();
  expect(host.create).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
});

it("keeps the schedule and the cron in agreement, both ways", async () => {
  openAt("/automations/new");
  const cron = await screen.findByRole("textbox", { name: "Cron" });
  const repeat = screen.getByRole("combobox", { name: "Repeat" });
  expect(repeat).toHaveTextContent("Weekdays");

  fireEvent.change(cron, { target: { value: "30 6 * * *" } });
  expect(repeat).toHaveTextContent("Every day");
  expect(screen.getByLabelText("At")).toHaveValue("06:30");

  fireEvent.change(cron, { target: { value: "*/5 * * * *" } });
  expect(repeat).toHaveTextContent("Custom");
  expect(screen.queryByLabelText("At")).not.toBeInTheDocument();

  fireEvent.change(cron, { target: { value: "0 8" } });
  expect(
    await screen.findByText("A cron has 5 fields, this one has 2."),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
});

it("warns that a flow asks a question", async () => {
  host.flowAsks.mockResolvedValue({ step: 5 });
  openAt(`/automations/new?flow=${encodeURIComponent(FLOW_ID)}`);

  expect(
    await screen.findByText(
      "This flow asks you a question at step 5. Each run will wait for you there.",
    ),
  ).toBeVisible();
});

it("asks to trust the scripts of the flow before it saves", async () => {
  host.prepare.mockResolvedValue({
    ...NOTHING_TO_ASK,
    questions: [
      {
        role: "flow",
        level: "project",
        root: ROOT,
        script: "scripts/collect.sh",
        reason: "new",
        fingerprint: "abc",
        content: "#!/bin/sh\ntrue\n",
        diff: null,
      },
    ],
  });
  host.update.mockResolvedValue({ automation: detailOf(), errors: null });
  const at = openAt(`/automations/${ID}/edit`);

  await userEvent.click(await screen.findByRole("button", { name: "Save" }));
  const dialog = await screen.findByRole("dialog");
  expect(host.update).not.toHaveBeenCalled();
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Trust and save/u }),
  );

  await waitFor(() => {
    expect(at.pathname()).toBe(`/automations/${ID}`);
  });
  expect(host.trust).toHaveBeenCalledOnce();
});

it("shows a secret as kept without its value, and saves without it", async () => {
  host.update.mockResolvedValue({ automation: detailOf(), errors: null });
  const at = openAt(`/automations/${ID}/edit`);

  const secret = await screen.findByLabelText(/^Token/u);
  expect(secret).toHaveValue("");
  expect(secret).toHaveAttribute(
    "placeholder",
    "Kept in the Keychain. Type to replace it.",
  );
  await userEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => {
    expect(at.pathname()).toBe(`/automations/${ID}`);
  });
  expect(host.update).toHaveBeenCalledWith(
    expect.objectContaining({ id: ID, inputs: { client: "acme" } }),
  );
});

it("says each run, and opens the task of a run, live or archived", async () => {
  host.occurrences.mockResolvedValue({
    occurrences: [
      occurrence({
        id: "00000000-0000-4000-8000-0000000000c1",
        status: "failed",
        failedStep: { number: 2, name: "analyse" },
        task: { id: "00000000-0000-4000-8000-0000000000d1", place: "live" },
        startedAt: new Date(2026, 11, 25, 8, 0).toISOString(),
        endedAt: new Date(2026, 11, 25, 8, 3).toISOString(),
      }),
      occurrence({
        id: "00000000-0000-4000-8000-0000000000c2",
        namedAt: new Date(2026, 11, 24, 8).toISOString(),
        task: { id: "00000000-0000-4000-8000-0000000000d2", place: "archived" },
      }),
      occurrence({
        id: "00000000-0000-4000-8000-0000000000c3",
        namedAt: new Date(2026, 11, 21, 8).toISOString(),
        status: "missed",
        lateReason: "asleep",
      }),
    ],
    total: 3,
    next: null,
  });
  openAt(`/automations/${ID}`);

  await screen.findByRole("list", { name: "Runs" });
  expect(rows()).toEqual([
    "Yesterday 08:00Failed at step 2, analyse3m",
    "Thu 24 Dec 08:00Done",
    "Mon 21 Dec 08:00Missed: this Mac was asleep",
  ]);
  const [live, archived, missed] = screen.getAllByRole("listitem");
  expect(within(live ?? document.body).getByRole("link")).toHaveAttribute(
    "href",
    "/tasks/00000000-0000-4000-8000-0000000000d1",
  );
  expect(within(archived ?? document.body).getByRole("link")).toHaveAttribute(
    "href",
    "/archived/tasks/00000000-0000-4000-8000-0000000000d2?from=automation",
  );
  expect(
    within(missed ?? document.body).queryByRole("link"),
  ).not.toBeInTheDocument();
});

it("reads the older runs near the end of the list", async () => {
  const next = {
    namedAt: new Date(2026, 11, 24, 8).toISOString(),
    id: "00000000-0000-4000-8000-000000000124",
  };
  host.occurrences.mockImplementation(({ after }) =>
    Promise.resolve(
      after === null
        ? runsOn([25, 24], { total: 60, next })
        : runsOn([23], { total: 60 }),
    ),
  );
  openAt(`/automations/${ID}`);
  await screen.findByRole("list", { name: "Runs" });
  expect(rows()).toHaveLength(2);

  act(() => {
    nearTheEnd?.();
  });

  expect(await screen.findByText("The first run")).toBeVisible();
  expect(rows()).toHaveLength(3);
  expect(host.occurrences).toHaveBeenLastCalledWith(
    expect.objectContaining({ after: next }),
  );
});

it("starts a run on demand and shows it on top", async () => {
  host.runNow.mockResolvedValue({ occurrence: null });
  openAt(`/automations/${ID}`);
  const run = await screen.findByRole("button", { name: "Run now" });
  await screen.findByText("No run on this Mac yet.");
  host.occurrences.mockResolvedValue({
    occurrences: [
      occurrence({
        status: "working",
        step: 1,
        steps: 5,
        namedAt: NOW.toISOString(),
      }),
    ],
    total: 1,
    next: null,
  });

  await userEvent.click(run);

  expect(await screen.findByRole("listitem")).toHaveTextContent(
    "NowWorking, step 1 of 5",
  );
  expect(host.runNow).toHaveBeenCalledWith({ id: ID });
});

it("offers no run on demand when the flow needs what an event brings", async () => {
  host.get.mockResolvedValue({
    automation: detailOf({}, { inputs: {}, needsEvent: true }),
  });
  openAt(`/automations/${ID}`);

  expect(await screen.findByRole("link", { name: "Edit" })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Run now" }),
  ).not.toBeInTheDocument();
});

it("says why a paused automation does not run, and leads to the input to fill in", async () => {
  shown({ pause: WEEK_PAUSE, nextRunAt: null });
  const at = openAt(`/automations/${ID}`);

  expect(
    await screen.findByText(
      "/client-report now asks for Client. Runs are paused until you fill it in.",
    ),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("link", { name: "Fill in Client" }));

  await waitFor(() => {
    expect(at.search()).toEqual({ fill: "client" });
  });
  expect(at.pathname()).toBe(`/automations/${ID}/edit`);
});

it("offers to add the repository of an automation when it is not here, and nothing to run", async () => {
  shown({
    enabled: false,
    repoMissing: true,
    nextRunAt: null,
  });
  openAt(`/automations/${ID}`);

  expect(
    await screen.findByText(
      "The repository client-reports is not on this Mac. Add it, then turn this automation on.",
    ),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Add repository" })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Run now" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("switch")).not.toBeInTheDocument();
});

it("deletes an automation once confirmed, and puts it back when the host refuses", async () => {
  const answer = Promise.withResolvers<{ id: string }>();
  host.remove.mockReturnValue(answer.promise);
  const at = openAt(`/automations/${ID}`);

  await userEvent.click(await screen.findByRole("button", { name: "More" }));
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Delete this automation…" }),
  );
  expect(host.remove).not.toHaveBeenCalled();
  await userEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: /^Delete/u,
    }),
  );

  await waitFor(() => {
    expect(at.pathname()).toBe("/automations");
  });
  expect(await screen.findByText("No automations yet")).toBeVisible();
  answer.reject(new Error("no"));

  expect(await screen.findByRole("listitem")).toHaveTextContent(
    "Client report",
  );
  await waitFor(() => {
    expect(host.notice).toHaveBeenCalledWith("AUTOMATION.NOT_DELETED", {
      name: "Client report",
    });
  });
});

it("says an automation that was deleted is no longer here", async () => {
  host.get.mockResolvedValue({ automation: null });
  openAt(`/automations/${ID}`);

  expect(
    await screen.findByText("This automation is no longer here"),
  ).toBeVisible();
});

it("lists on the page of a flow the automations that run it", async () => {
  host.list.mockResolvedValue({
    automations: [
      automation(),
      automation({
        id: "00000000-0000-4000-8000-000000000002",
        name: "Another flow",
        flow: { id: "project:/code/x:y", level: "project", name: "y" },
      }),
    ],
  });
  host.flow.mockResolvedValue({
    ...FLOW,
    onCheckout: false,
    problem: null,
  } as unknown as null);
  openAt(`/flows/${encodeURIComponent(FLOW_ID)}`);

  const region = await screen.findByRole("region", { name: "Automations" });
  expect(rows()).toEqual(["Client reportWeekdays at 08:00"]);
  expect(
    await within(region).findByRole("link", { name: "Schedule" }),
  ).toHaveAttribute("href", expect.stringContaining("/automations/new?flow="));
});

it("sends the form again after a refusal, once the cause is gone", async () => {
  host.update.mockResolvedValueOnce({
    automation: null,
    errors: { ...NO_ERRORS, flow: "broken", flowProblem: "no steps." },
  });
  host.update.mockResolvedValueOnce({ automation: detailOf(), errors: null });
  const at = openAt(`/automations/${ID}/edit`);
  const save = await screen.findByRole("button", { name: "Save" });

  await userEvent.click(save);
  expect(
    await screen.findByText("/client-report cannot run: no steps."),
  ).toBeVisible();
  await userEvent.click(save);

  await waitFor(() => {
    expect(at.pathname()).toBe(`/automations/${ID}`);
  });
  expect(host.update).toHaveBeenCalledTimes(2);
});

it("says a change was not saved when the user has left the form", async () => {
  const answer = Promise.withResolvers<AutomationSaved>();
  host.update.mockReturnValue(answer.promise);
  const at = openAt(`/automations/${ID}/edit`);
  await userEvent.click(await screen.findByRole("button", { name: "Save" }));
  await waitFor(() => {
    expect(host.update).toHaveBeenCalledOnce();
  });
  await at.go("/automations");

  answer.resolve({
    automation: null,
    errors: { ...NO_ERRORS, secrets: "not-kept" },
  });

  await waitFor(() => {
    expect(host.action).toHaveBeenCalledWith(
      "AUTOMATION.NOT_SAVED",
      expect.anything(),
    );
  });
  expect(at.pathname()).toBe("/automations");
  act(() => {
    host.action.mock.calls[0]?.[1].onAction();
  });
  expect(
    await screen.findByText(
      "The Keychain did not keep the secret values. Unlock it, then save again.",
    ),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
});

it("asks for a secret again when the automation moves to another repository", async () => {
  shown({
    repo: {
      id: "00000000-0000-4000-8000-0000000000b9",
      name: "old",
      remote: null,
    },
  });
  openAt(`/automations/${ID}/edit`);

  const secret = await screen.findByLabelText(/^Token/u);
  expect(secret).not.toHaveAttribute(
    "placeholder",
    "Kept in the Keychain. Type to replace it.",
  );
  await userEvent.click(screen.getByRole("button", { name: "Save" }));

  expect(secret).toHaveFocus();
  expect(host.update).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
});

it("shows what is wrong with the input the banner leads to", async () => {
  host.get.mockResolvedValue({
    automation: detailOf({ pause: WEEK_PAUSE }, { inputs: {} }),
  });
  openAt(`/automations/${ID}/edit?fill=client`);

  expect(await screen.findByRole("radio", { name: "acme" })).toHaveFocus();
  expect(screen.getByText("/client-report needs its Client.")).toBeVisible();
});

it("offers to read the flows again when the form could not load them", async () => {
  host.groups.mockRejectedValueOnce(new Error("no"));
  openAt("/automations/new");

  await userEvent.click(
    await screen.findByRole("button", { name: "Try again" }),
  );

  expect(await screen.findByRole("combobox", { name: "Flow" })).toBeVisible();
});

it("does not say a run could not start when only its history could not be read", async () => {
  host.runNow.mockResolvedValue({ occurrence: null });
  openAt(`/automations/${ID}`);
  const run = await screen.findByRole("button", { name: "Run now" });
  await screen.findByText("No run on this Mac yet.");
  host.occurrences.mockRejectedValue(new Error("no"));
  const reads = host.occurrences.mock.calls.length;

  await userEvent.click(run);

  await waitFor(() => {
    expect(host.occurrences.mock.calls.length).toBeGreaterThan(reads + 1);
  });
  expect(host.notice).not.toHaveBeenCalled();
});

it("says on the page of a flow that its automations could not be loaded", async () => {
  host.list.mockRejectedValue(new Error("no"));
  openAt(`/flows/${encodeURIComponent(FLOW_ID)}`);

  const region = await screen.findByRole("region", { name: "Automations" });
  expect(region).toHaveTextContent("Your automations could not be loaded.");
});

it("says what an automation that is off needs, in the list and on the page of its flow", async () => {
  shown({
    enabled: false,
    repoMissing: true,
  });
  const at = openAt("/automations");
  expect(await screen.findByRole("listitem")).toHaveTextContent(
    "Needs client-reports",
  );
  await at.go(`/flows/${encodeURIComponent(FLOW_ID)}`);

  const region = await screen.findByRole("region", { name: "Automations" });
  expect(region).toHaveTextContent("Needs client-reports");
});

const DIGEST: FlowEntry = {
  ...FLOW,
  inputs: [],
  inputCount: 0,
  launchAsk: "text",
};

const TEXT = "the tickets of last week that nobody took, by customer";

function takingText(): void {
  const [group] = GROUPS.groups;
  host.groups.mockResolvedValue({
    groups: group === undefined ? [] : [{ ...group, flows: [DIGEST] }],
  });
}

it("asks for the text of a flow that takes one, and sends it", async () => {
  takingText();
  host.create.mockResolvedValue({ automation: detailOf(), errors: null });
  openAt(`/automations/new?flow=${encodeURIComponent(FLOW_ID)}`);
  const text = await screen.findByRole("textbox", {
    name: /What should it work on/u,
  });

  await userEvent.click(screen.getByRole("button", { name: "Create" }));
  expect(
    screen.getByText("Say what /client-report should work on."),
  ).toBeVisible();
  expect(text).toHaveFocus();
  expect(host.create).not.toHaveBeenCalled();
  fireEvent.change(text, { target: { value: ` ${TEXT} ` } });
  await userEvent.click(screen.getByRole("button", { name: "Create" }));

  await waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({ launchText: TEXT, inputs: {} }),
    );
  });
  expect(host.prepare).toHaveBeenCalledWith(
    expect.objectContaining({
      prompt: `/client-report ${TEXT}`,
      inputs: null,
    }),
  );
});

it("changes the text an automation keeps", async () => {
  takingText();
  host.get.mockResolvedValue({
    automation: detailOf(
      {},
      { launchText: TEXT, inputs: {}, secretInputs: [] },
    ),
  });
  host.update.mockResolvedValue({ automation: detailOf(), errors: null });
  openAt(`/automations/${ID}/edit`);

  const text = await screen.findByRole("textbox", {
    name: /What should it work on/u,
  });
  expect(text).toHaveValue(TEXT);
  fireEvent.change(text, { target: { value: "this week" } });
  await userEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => {
    expect(host.update).toHaveBeenCalledWith(
      expect.objectContaining({ launchText: "this week" }),
    );
  });
});

it("leads from the pause to the text the flow now asks for", async () => {
  takingText();
  const paused: Partial<Automation> = {
    pause: { reason: "launch-text-missing", inputs: [], problem: null },
    nextRunAt: null,
  };
  host.list.mockResolvedValue({ automations: [automation(paused)] });
  host.get.mockResolvedValue({
    automation: detailOf(paused, { inputs: {}, secretInputs: [] }),
  });
  openAt(`/automations/${ID}`);

  expect(
    await screen.findByText(
      "/client-report now asks what to work on. Runs are paused until you fill it in.",
    ),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("link", { name: "Fill it in" }));

  expect(
    await screen.findByRole("textbox", { name: /What should it work on/u }),
  ).toHaveFocus();
  expect(
    screen.getByText("Say what /client-report should work on."),
  ).toBeVisible();
});

it("cuts a long text on the line under the name", async () => {
  host.get.mockResolvedValue({
    automation: detailOf({}, { launchText: TEXT, inputs: {} }),
  });
  openAt(`/automations/${ID}`);

  expect(
    await screen.findByText("the tickets of last week that nobody too…"),
  ).toBeVisible();
});

const ELSEWHERE: Partial<Automation> = {
  runsHere: false,
  enabled: false,
  nextRunAt: null,
};

const BACK =
  "Your automations are back from Northwind, off. Turning one on here turns it off on your other computer.";

const MOVED =
  "This automation runs on your other computer. Turning it on here turns it off there.";

function back(changes: Partial<Automation> = {}): void {
  host.server.mockResolvedValue({ connections: [NORTHWIND], shown: ORG });
  shown({ ...ELSEWHERE, ...changes });
}

it("says the automations came back off, and turns one on before the host answers", async () => {
  back();
  const answer = Promise.withResolvers<{ automation: null }>();
  host.turn.mockReturnValue(answer.promise);
  openAt("/automations");

  expect(await screen.findByText(BACK)).toBeVisible();
  const row = screen.getByRole("listitem");
  expect(row).toHaveTextContent("None on this Mac");
  expect(row).toHaveTextContent("Off");
  const toggle = within(row).getByRole("switch", { name: "Client report" });
  await userEvent.click(toggle);

  expect(toggle).toBeChecked();
  expect(row).toHaveTextContent("No run yet");
  expect(screen.queryByText(BACK)).not.toBeInTheDocument();
  answer.reject(
    new ORPCError("AUTOMATION.REPO_NOT_CONNECTED", { defined: false }),
  );
  await waitFor(() => {
    expect(host.notice).toHaveBeenCalledWith("AUTOMATION.REPO_NOT_CONNECTED", {
      name: "Client report",
    });
  });
  expect(toggle).not.toBeChecked();
  expect(row).toHaveTextContent("None on this Mac");
  expect(screen.getByText(BACK)).toBeVisible();
});

it("does not say every automation came back when some run here", async () => {
  back();
  host.list.mockResolvedValue({
    automations: [
      automation(ELSEWHERE),
      automation({ id: "00000000-0000-4000-8000-000000000002" }),
    ],
  });
  openAt("/automations");

  expect(
    await screen.findByText(
      "Some automations run on your other computer. Turning one on here turns it off there.",
    ),
  ).toBeVisible();
  expect(screen.queryByText(BACK)).not.toBeInTheDocument();
});

it("does not say an automation came back when it ran here before", async () => {
  back({ lastRun: occurrence() });
  openAt("/automations");

  expect(
    await screen.findByText(/^Some automations run on your other computer/u),
  ).toBeVisible();
  expect(screen.queryByText(BACK)).not.toBeInTheDocument();
});

it("can still be turned off from its menu when its repository is gone", async () => {
  shown({ repoMissing: true });
  host.turn.mockResolvedValue({ automation: null });
  openAt(`/automations/${ID}`);

  await userEvent.click(await screen.findByRole("button", { name: "More" }));
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Turn off" }),
  );

  expect(host.turn).toHaveBeenCalledWith({ id: ID, enabled: false });
});

it("offers no way to turn on an automation whose repository is not here", async () => {
  back({ repoMissing: true });
  const at = openAt("/automations");

  const row = await screen.findByRole("listitem");
  expect(row).toHaveTextContent("Needs client-reports");
  expect(within(row).queryByRole("switch")).not.toBeInTheDocument();
  await at.go(`/automations/${ID}`);
  expect(
    await screen.findByRole("button", { name: "Add repository" }),
  ).toBeVisible();
  expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "More" }));
  expect(
    (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
  ).toEqual(["Edit", "Delete this automation…"]);
});

it("says where the earlier runs are when none ran here", async () => {
  back();
  openAt(`/automations/${ID}`);

  expect(
    await screen.findByText(
      "No run on this Mac yet. Earlier runs stay on your other computer.",
    ),
  ).toBeVisible();
  expect(screen.queryByText(MOVED)).not.toBeInTheDocument();
});

it("asks for the secrets again before it turns on, never to pause right after", async () => {
  back({ missingSecrets: ["token"] });
  host.get.mockResolvedValue({
    automation: detailOf(
      { ...ELSEWHERE, missingSecrets: ["token"] },
      { secretInputs: [{ name: "token", kept: false }] },
    ),
  });
  host.update.mockResolvedValue({
    automation: detailOf(ELSEWHERE),
    errors: null,
  });
  host.turn.mockResolvedValue({ automation: null });
  const at = openAt("/automations");
  const row = await screen.findByRole("listitem");
  expect(row).toHaveTextContent("Needs a secret");
  await userEvent.click(within(row).getByRole("switch"));

  await waitFor(() => {
    expect(at.pathname()).toBe(`/automations/${ID}/edit`);
  });
  const field = await screen.findByLabelText(/^Token/u);
  await waitFor(() => {
    expect(field).toHaveFocus();
  });
  expect(host.turn).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole("button", { name: "Save and turn on" }),
  );
  expect(
    await screen.findByText("Token is not on this Mac. Type it again."),
  ).toBeVisible();
  expect(host.update).not.toHaveBeenCalled();
  await userEvent.type(field, "s3cret");
  await userEvent.click(
    screen.getByRole("button", { name: "Save and turn on" }),
  );

  await waitFor(() => {
    expect(host.turn).toHaveBeenCalledWith({ id: ID, enabled: true });
  });
  expect(host.update.mock.calls[0]?.[0].inputs).toEqual({
    client: "acme",
    token: "s3cret",
  });
  expect(at.pathname()).toBe(`/automations/${ID}`);
});

it("leads from the page to the secrets to type again", async () => {
  back({ missingSecrets: ["token", "key"] });
  const at = openAt(`/automations/${ID}`);

  expect(
    await screen.findByText(
      "The secrets token and key are not on this Mac. Type them again to turn this automation on.",
    ),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("link", { name: "Type them again" }));

  await waitFor(() => {
    expect(at.pathname()).toBe(`/automations/${ID}/edit`);
  });
  expect(at.search()).toEqual({ fill: "token", turnOn: true });
});

it("says on its open page that another computer took the automation over", async () => {
  const told = Promise.withResolvers<{
    automationId: string;
    archivedTaskIds: string[];
  }>();
  host.changes.mockReturnValueOnce(told.promise);
  openAt(`/automations/${ID}`);
  expect(
    await screen.findByRole("switch", { name: "Client report" }),
  ).toBeChecked();

  back();
  told.resolve({ automationId: ID, archivedTaskIds: [] });

  expect(await screen.findByText(MOVED)).toBeVisible();
  expect(
    screen.getByRole("switch", { name: "Client report" }),
  ).not.toBeChecked();
});

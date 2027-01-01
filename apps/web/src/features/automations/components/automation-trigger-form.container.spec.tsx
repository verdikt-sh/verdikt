import type {
  AutomationDetail,
  AutomationErrors,
  AutomationSaved,
  CreateAutomationInput,
  FlowEntry,
  FlowGroups,
  Preferences,
  PreparedStart,
  Repo,
  SchedulePreview,
  Server,
  ToolDetailRead,
  ToolTrusted,
  TriggerTool,
  TriggerTools,
  TrustToolInput,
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { INSTALLATION } from "~/__tests__/agents";
import { triggeredAutomation } from "~/__tests__/automations";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { CONNECTED_TO_NORTHWIND } from "~/__tests__/server-state";
import { toolDetail, toolInput, toolSummary } from "~/__tests__/tools";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { EditAutomationContainer } from "~/features/automations/edit-automation.container";
import { NewAutomationContainer } from "~/features/automations/new-automation.container";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<{ automation: AutomationDetail | null }>>(),
  create: vi.fn<(input: CreateAutomationInput) => Promise<AutomationSaved>>(),
  update: vi.fn<(input: UpdateAutomationInput) => Promise<AutomationSaved>>(),
  preview: vi.fn<(input: { cron: string }) => Promise<SchedulePreview>>(),
  prepare: vi.fn<(input: object) => Promise<PreparedStart>>(),
  groups: vi.fn<() => Promise<FlowGroups>>(),
  triggers: vi.fn<() => Promise<TriggerTools>>(),
  tool: vi.fn<() => Promise<ToolDetailRead>>(),
  repos: vi.fn<() => Promise<{ repos: Repo[] }>>(),
  server: vi.fn<() => Promise<Server>>(),
  trust: vi.fn<(input: TrustToolInput) => Promise<ToolTrusted>>(),
  action: vi.fn<(code: string, options: { onAction: () => void }) => void>(),
}));

vi.mock("~/lib/notify", async (original) => ({
  ...(await original<object>()),
  notifyWithAction: host.action,
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    automation: {
      list: () => Promise.resolve({ automations: [] }),
      get: () => host.get(),
      create: (input) => host.create(input),
      update: (input) => host.update(input),
      preview: (input) => host.preview(input),
      flowAsks: () => Promise.resolve({ step: null }),
      trustTool: (input) => host.trust(input),
    },
    tool: { triggers: () => host.triggers(), get: () => host.tool() },
    server: { get: () => host.server() },
    preference: { get: () => Promise.resolve(PREFERENCES) },
    flow: {
      groups: () => host.groups(),
      get: () => Promise.resolve(null),
      prepare: (input) => host.prepare(input),
    },
    skill: {
      list: () =>
        Promise.resolve({
          skills: [],
          outranked: [],
          folders: { project: [], personal: [] },
        }),
    },
    repo: {
      list: () => host.repos(),
      branches: () => Promise.resolve({ branches: [], failure: null }),
    },
    agentProvider: {
      find: ({ agent }) =>
        Promise.resolve({
          installation: agent === "claude" ? INSTALLATION : null,
        }),
      models: () =>
        Promise.resolve({ complete: false, hooksOff: false, models: [] }),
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
  permissionMode: "full-access",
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

const ROOT = "/code/platform";

const FLOW_ID = `project:${ROOT}:fix-ticket`;

const NEW = `/automations/new?flow=${encodeURIComponent(FLOW_ID)}`;

const REPO = {
  id: "00000000-0000-4000-8000-0000000000b1",
  name: "platform",
  firstName: "ada",
  root: ROOT,
  startBranch: { ref: "main", name: "main" },
};

const TICKET: FlowEntry["inputs"][number] = {
  name: "ticket",
  types: ["text"],
  required: true,
  default: null,
  label: "Ticket",
  description: null,
  options: [],
  many: false,
  min: null,
  max: null,
  suggests: false,
  strict: false,
  secret: false,
  items: null,
  budget: null,
};

const DETAILS = { ...TICKET, name: "details", label: "Details" };

const NOTES = { ...TICKET, name: "notes", label: "Notes", required: false };

const TEAM = {
  ...TICKET,
  name: "team",
  label: "Team",
  types: ["choice" as const],
  options: ["api", "web"],
};

const TOKEN = { ...TICKET, name: "token", label: "Token", secret: true };

const FLOW: FlowEntry = {
  id: FLOW_ID,
  token: "/fix-ticket",
  name: "fix-ticket",
  description: null,
  level: "project",
  repoPath: ROOT,
  stepCount: 3,
  inputCount: 1,
  chain: [],
  extension: ".yaml",
  notReadyIn: [],
  launchAsk: "inputs",
  inputs: [TICKET, DETAILS],
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
};

const READY: TriggerTool = {
  level: "personal",
  repoId: null,
  name: "tickets/ready",
  description: "Tickets that are ready to be worked on.",
  inputs: [],
  fields: [
    { name: "ticket", type: "text", required: true },
    { name: "summary", type: "text", required: false },
  ],
  saysWhoActed: true,
  secrets: [],
  trust: "trusted",
  fingerprint: "one",
  problem: null,
};

const BUILDS: TriggerTool = {
  ...READY,
  name: "builds/broken",
  description: "Builds that fail.",
  fields: [],
  saysWhoActed: false,
};

const WEBSITE: Repo = {
  ...REPO,
  id: "00000000-0000-4000-8000-0000000000b2",
  name: "website",
  root: "/code/website",
};

const OF_PLATFORM: TriggerTool = {
  ...READY,
  level: "project",
  repoId: REPO.id,
};

const OF_WEBSITE: TriggerTool = { ...OF_PLATFORM, repoId: WEBSITE.id };

const PERSONAL_FLOW = {
  id: "personal:fix-ticket",
  level: "personal",
  repoPath: null,
} as const;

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
  cron: null,
};

const TRIGGERED = triggeredAutomation(
  {},
  {
    flow: { id: FLOW_ID, level: "project", name: "fix-ticket" },
    repo: { id: REPO.id, name: "platform", remote: null },
  },
);

const ID = TRIGGERED.id;

type Starts = Extract<CreateAutomationInput["starts"], { kind: "tool" }>;

function detailOf(
  starts: Partial<Starts> = {},
  more: Partial<AutomationDetail> = {},
): AutomationDetail {
  if (TRIGGERED.starts.kind !== "tool") {
    throw new Error("A tool starts this automation.");
  }
  return {
    automation: { ...TRIGGERED, starts: { ...TRIGGERED.starts, ...starts } },
    launchText: null,
    agent: null,
    inputs: {},
    secretInputs: [],
    needsEvent: true,
    askedEvents: [],
    queued: [],
    ...more,
  };
}

function flowWith(more: Partial<FlowEntry>): void {
  host.groups.mockResolvedValue({
    groups: [
      {
        kind: "project",
        repoPath: ROOT,
        label: "platform",
        path: ".verdikt/flows/",
        baseRefMissing: false,
        flows: [{ ...FLOW, ...more }],
      },
    ],
  });
}

function openAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <HeaderSlot name="title" />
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
        page("/automations/", () => null),
        page("/automations/new", NewAutomationContainer),
        page("/automations/$automationId", () => null),
        page(
          "/automations/$automationId_/edit",
          EditAutomationContainer,
        ).update({
          id: "/automations/$automationId_/edit",
          path: "/automations/$automationId/edit",
        } as never),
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
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { pathname: () => router.state.location.pathname };
}

async function chooseIn(name: string | RegExp, option: RegExp): Promise<void> {
  const box = await screen.findByRole("combobox", { name });
  await waitFor(() => {
    expect(box).toBeEnabled();
  });
  box.focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

async function startFromTool(tool?: RegExp): Promise<void> {
  await userEvent.click(
    await screen.findByRole("button", { name: "From a tool" }),
  );
  if (tool !== undefined) {
    await chooseIn("Tool", tool);
  }
}

function press(name: string): Promise<void> {
  return userEvent.click(screen.getByRole("button", { name }));
}

async function startsSent(): Promise<unknown> {
  await waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  return host.create.mock.calls[0]?.[0].starts;
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
  HTMLElement.prototype.scrollIntoView = () => undefined;
  for (const mock of Object.values(host)) mock.mockReset();
  flowWith({});
  host.get.mockResolvedValue({ automation: detailOf() });
  host.triggers.mockResolvedValue({ tools: [READY, BUILDS] });
  host.tool.mockResolvedValue(null);
  host.repos.mockResolvedValue({ repos: [REPO] });
  host.server.mockResolvedValue({ connections: [], shown: null });
  host.prepare.mockResolvedValue(NOTHING_TO_ASK);
  host.preview.mockResolvedValue({ problem: null, next: [] });
  host.create.mockResolvedValue({ automation: detailOf(), errors: null });
  host.update.mockResolvedValue({ automation: detailOf(), errors: null });
});

afterEach(async () => {
  const cancel = screen.queryByRole("button", { name: "Cancel" });
  if (cancel !== null) await userEvent.click(cancel);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what starts an automation", () => {
  it("creates one a tool starts, with the title and the fields of the same name in its inputs", async () => {
    const at = openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    expect(
      screen.getByRole("combobox", { name: /^Ticket/u }),
    ).toHaveTextContent("Ticket");
    expect(
      screen.getByRole("combobox", { name: /^Details/u }),
    ).toHaveTextContent("Title");
    await press("Create");

    expect(await startsSent()).toEqual({
      kind: "tool",
      tool: { level: "personal", name: "tickets/ready" },
      values: {},
      whose: { kind: "mine" },
      fills: {
        inputs: { ticket: "ticket", details: "title" },
        launchText: null,
      },
      everyMinutes: 1,
    });
    expect(host.create.mock.calls[0]?.[0].inputs).toEqual({});
    await waitFor(() => {
      expect(at.pathname()).toBe("/automations");
    });
  });

  it("keeps what was typed on both sides when it goes from one to the other", async () => {
    host.triggers.mockResolvedValue({
      tools: [{ ...READY, inputs: [toolInput("column")] }, BUILDS],
    });
    openAt(NEW);
    fireEvent.change(await screen.findByRole("textbox", { name: "Cron" }), {
      target: { value: "30 6 * * *" },
    });

    await startFromTool(/^tickets\/ready/u);
    expect(
      screen.queryByRole("textbox", { name: "Cron" }),
    ).not.toBeInTheDocument();
    await userEvent.type(
      screen.getByRole("textbox", { name: /^column/u }),
      "Ready",
    );
    await press("On a schedule");
    expect(screen.getByRole("textbox", { name: "Cron" })).toHaveValue(
      "30 6 * * *",
    );
    await press("From a tool");

    expect(screen.getByRole("textbox", { name: /^column/u })).toHaveValue(
      "Ready",
    );
  });

  it("does not let a cron nobody uses block a tool", async () => {
    host.preview.mockResolvedValue({
      problem: { reason: "fields", part: null, value: "0 8" },
      next: [],
    });
    openAt(NEW);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
    });
    await startFromTool(/^tickets\/ready/u);

    expect(screen.getByRole("button", { name: "Create" })).toBeEnabled();
  });
});

function scriptOf(trust: "new" | "changed"): ToolDetailRead {
  return toolDetail(
    toolSummary({ name: READY.name, level: "personal", trust }),
    {
      approval: {
        fingerprint: "read-one",
        content: "--- tickets/ready.sh\necho tickets\n",
        holdsMore: false,
        loadsOutside: false,
        diff: null,
      },
    },
  );
}

describe("a tool of a repository", () => {
  beforeEach(() => {
    host.repos.mockResolvedValue({ repos: [REPO, WEBSITE] });
    host.triggers.mockResolvedValue({
      tools: [OF_PLATFORM, OF_WEBSITE, READY, BUILDS],
    });
  });

  it("is offered beside the user's own, for the repository of the flow alone, and says which one it is", async () => {
    openAt(NEW);
    await startFromTool();
    const box = screen.getByRole("combobox", { name: "Tool" });
    box.focus();
    await userEvent.keyboard("{Enter}");

    expect(
      (await screen.findAllByRole("option")).map((one) => one.textContent),
    ).toEqual(["tickets/readyplatform", "tickets/ready", "builds/broken"]);
    await userEvent.click(
      screen.getByRole("option", { name: /^tickets\/ready\s*platform/u }),
    );
    expect(box).toHaveTextContent("tickets/readyplatform");
    await press("Create");

    expect(await startsSent()).toMatchObject({
      tool: { level: "project", name: READY.name },
    });
  });

  it("is taken alone when the others belong to other repositories", async () => {
    host.triggers.mockResolvedValue({ tools: [OF_WEBSITE, OF_PLATFORM] });
    openAt(NEW);
    await startFromTool();
    await press("Create");

    expect(await startsSent()).toMatchObject({
      tool: { level: "project", name: READY.name },
    });
  });

  it("stays chosen but blocks when the flow turns out to run in another one", async () => {
    openAt("/automations/new");
    await startFromTool(/^tickets\/ready\s*website/u);
    await chooseIn("Flow", /^\/fix-ticket/u);

    expect(
      await screen.findByText(
        "tickets/ready belongs to website, and this automation runs in platform. Choose a tool of platform or one of yours.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Tool" })).toHaveTextContent(
      "tickets/readywebsite",
    );
    await press("Create");
    expect(host.create).not.toHaveBeenCalled();

    await chooseIn("Tool", /^tickets\/ready\s*platform/u);
    await press("Create");
    expect(await startsSent()).toMatchObject({
      tool: { level: "project", name: READY.name },
    });
  });

  it("is not swapped for the one of the same name when the user changes the repository", async () => {
    flowWith(PERSONAL_FLOW);
    const saved = detailOf({
      tool: { level: "project", name: READY.name },
      fills: { inputs: { ticket: "id", details: "title" }, launchText: null },
    });
    host.get.mockResolvedValue({
      automation: {
        ...saved,
        automation: {
          ...saved.automation,
          flow: {
            id: PERSONAL_FLOW.id,
            level: "personal",
            name: "fix-ticket",
          },
        },
      },
    });
    openAt(`/automations/${ID}/edit`);
    expect(
      await screen.findByText("Tickets that are ready to be worked on."),
    ).toBeVisible();
    await chooseIn("Repository", /^website/u);

    expect(
      await screen.findByText(
        "tickets/ready belongs to platform, and this automation runs in website. Choose a tool of website or one of yours.",
      ),
    ).toBeVisible();
    await press("Save");
    expect(host.update).not.toHaveBeenCalled();
  });
});

describe("the tool that starts it", () => {
  it("says how to make a tool when there is none, and does not save", async () => {
    host.triggers.mockResolvedValue({ tools: [] });
    openAt(NEW);
    await startFromTool();

    expect(
      await screen.findByText("No tool can start this automation yet."),
    ).toBeVisible();
    const make = screen.getByRole("link", { name: "New tool" });
    expect(make).toHaveAttribute(
      "href",
      expect.stringContaining("/flows/tools/new"),
    );
    await press("Create");

    expect(make).toHaveFocus();
    expect(host.create).not.toHaveBeenCalled();
  });

  it("takes the only tool there is", async () => {
    host.triggers.mockResolvedValue({ tools: [READY] });
    openAt(NEW);
    await startFromTool();

    expect(
      await screen.findByText("Tickets that are ready to be worked on."),
    ).toBeVisible();
    await press("Create");
    expect(await startsSent()).toMatchObject({ tool: { name: READY.name } });
  });

  it("asks for the tool when none is chosen", async () => {
    openAt(NEW);
    await startFromTool();
    await press("Create");

    expect(screen.getByRole("combobox", { name: "Tool" })).toHaveFocus();
    expect(screen.getByText("Choose the tool that starts it.")).toBeVisible();
    expect(host.create).not.toHaveBeenCalled();
  });

  it("says at once what is wrong with a tool that cannot run", async () => {
    host.triggers.mockResolvedValue({
      tools: [{ ...READY, problem: "line 3: unknown type." }, BUILDS],
    });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    expect(
      screen.getByText("tickets/ready cannot run: line 3: unknown type."),
    ).toBeVisible();
    await press("Create");
    expect(host.create).not.toHaveBeenCalled();
  });

  it("says the tool of an automation is no longer there", async () => {
    host.triggers.mockResolvedValue({ tools: [BUILDS] });
    openAt(`/automations/${ID}/edit`);

    expect(
      await screen.findByText(
        "tickets/ready is no longer there, or its header no longer says trigger: true. Choose another tool.",
      ),
    ).toBeVisible();
  });

  it("offers to read the tools again when they could not be loaded", async () => {
    host.triggers.mockRejectedValueOnce(new Error("no answer"));
    openAt(NEW);
    await startFromTool();
    expect(
      await screen.findByText("Your tools could not be loaded."),
    ).toBeVisible();

    await press("Try again");

    await chooseIn("Tool", /^tickets\/ready/u);
    expect(
      screen.queryByText("Your tools could not be loaded."),
    ).not.toBeInTheDocument();
  });

  it("asks for what the tool looks for, says it is no secret, and sends it", async () => {
    host.triggers.mockResolvedValue({
      tools: [
        {
          ...READY,
          inputs: [
            toolInput("column"),
            toolInput("most", { type: "number", required: false, max: 50 }),
          ],
        },
        BUILDS,
      ],
    });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    expect(screen.getByText(/^Not a place for a key/u)).toBeVisible();
    await press("Create");
    const column = screen.getByRole("textbox", { name: /^column/u });
    expect(column).toHaveFocus();
    expect(screen.getByText("The tool needs column.")).toBeVisible();

    await userEvent.type(column, "Ready");
    await press("Create");

    expect(await startsSent()).toMatchObject({ values: { column: "Ready" } });
  });

  it("says which secrets are there and which are missing, with the way to Settings", async () => {
    host.triggers.mockResolvedValue({
      tools: [
        {
          ...READY,
          secrets: [
            { name: "TICKETS_KEY", found: "device", ready: true },
            { name: "TICKETS_URL", found: "missing", ready: false },
          ],
        },
        BUILDS,
      ],
    });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    const [found, missing] = within(
      screen.getByRole("list", { name: "Secrets of this tool" }),
    ).getAllByRole("listitem");
    expect(found).toHaveTextContent("TICKETS_KEYFound in Settings › Secrets");
    expect(missing).toHaveTextContent(/^TICKETS_URLMissing/u);
    expect(
      screen.getByRole("link", {
        name: "Set TICKETS_URL in Settings › Secrets",
      }),
    ).toHaveAttribute("href", "/settings/secrets");
  });

  it("has the script of a new tool read and trusted before it saves", async () => {
    host.triggers.mockResolvedValue({
      tools: [{ ...READY, trust: "new" }, BUILDS],
    });
    host.tool.mockResolvedValue(scriptOf("new"));
    host.trust.mockResolvedValue({ outcome: "trusted", tool: READY });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    expect(
      screen.getByText(
        "You have not trusted its script yet. Verdikt does not run it until you do.",
      ),
    ).toBeVisible();

    await press("Create");
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("echo tickets")).toBeVisible();
    expect(host.create).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole("button", { name: /^Trust and continue/u }),
    );

    await startsSent();
    expect(host.trust).toHaveBeenCalledWith({
      level: "personal",
      repoId: null,
      name: READY.name,
      fingerprint: "read-one",
    });
  });

  it("can be read and trusted without saving, and is not asked about again", async () => {
    host.triggers.mockResolvedValue({
      tools: [{ ...READY, trust: "changed" }, BUILDS],
    });
    host.tool.mockResolvedValue(scriptOf("changed"));
    host.trust.mockResolvedValue({ outcome: "trusted", tool: READY });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    await press("Read the script");
    const dialog = await screen.findByRole("dialog", {
      name: "Trust this change?",
    });
    await userEvent.click(
      await within(dialog).findByRole("button", { name: /^Trust/u }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Read the script" }),
      ).not.toBeInTheDocument();
    });
    expect(host.create).not.toHaveBeenCalled();
    await press("Create");
    await startsSent();
    expect(host.trust).toHaveBeenCalledOnce();
  });

  it("saves nothing when the script is not trusted", async () => {
    host.triggers.mockResolvedValue({
      tools: [{ ...READY, trust: "new" }, BUILDS],
    });
    host.tool.mockResolvedValue(scriptOf("new"));
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await press("Create");

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(host.create).not.toHaveBeenCalled();
    expect(host.trust).not.toHaveBeenCalled();
  });

  it("chooses how often it looks", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await chooseIn("Looks", /^Every 15 minutes$/u);
    await press("Create");

    expect(await startsSent()).toMatchObject({ everyMinutes: 15 });
  });
});

describe("whose changes count", () => {
  it("asks for the ids of the people chosen, and sends one of each", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await press("People I choose");
    await press("Create");
    const people = screen.getByRole("textbox", {
      name: "Ids of these people",
    });
    expect(people).toHaveFocus();
    expect(host.create).not.toHaveBeenCalled();

    fireEvent.change(people, { target: { value: "u1\n\n u2 \nu1" } });
    await press("Create");

    expect(await startsSent()).toMatchObject({
      whose: { kind: "chosen", people: ["u1", "u2"] },
    });
  });

  it("warns that everyone can give text to the agent", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await press("Everyone");

    expect(
      screen.getByText("Anyone who can write there gives text to your agent."),
    ).toBeVisible();
    await press("Create");
    expect(await startsSent()).toMatchObject({ whose: { kind: "everyone" } });
  });

  it("offers no choice when the tool does not say who acted, and says why", async () => {
    flowWith({ inputs: [TICKET] });
    openAt(NEW);
    await startFromTool(/^builds\/broken/u);

    expect(
      screen.queryByRole("button", { name: "Only me" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/does not say who made a change/u)).toBeVisible();
    await press("Create");
    expect(await startsSent()).toMatchObject({ whose: { kind: "everyone" } });
  });
});

describe("what fills the inputs of the flow", () => {
  it("takes a value typed once instead, straight from the keyboard", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await chooseIn(/^Details/u, /^A value you type$/u);

    const typed = screen.getByRole("textbox", { name: /^Details/u });
    expect(typed).toHaveFocus();
    await userEvent.type(typed, "Keep it short");
    await press("Create");

    expect(await startsSent()).toMatchObject({
      fills: { inputs: { ticket: "ticket" } },
    });
    expect(host.create.mock.calls[0]?.[0].inputs).toEqual({
      details: "Keep it short",
    });
  });

  it("shows what the tool finds as a chip, never as typed text", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await chooseIn(/^Details/u, /^A value you type$/u);

    expect(
      within(screen.getByRole("combobox", { name: /^Ticket/u })).getByText(
        "Ticket",
      ),
    ).toHaveAttribute("data-slot", "badge");
    expect(
      within(screen.getByRole("combobox", { name: /^Details/u })).getByText(
        "A value you type",
      ),
    ).not.toHaveAttribute("data-slot", "badge");
  });

  it("says that nothing fills an optional input, and opens a box only once asked", async () => {
    flowWith({ inputs: [TICKET, DETAILS, NOTES] });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    const notes = screen.getByRole("combobox", { name: /^Notes/u });
    expect(notes).toHaveTextContent("Nothing");
    expect(
      screen.queryByRole("textbox", { name: /^Notes/u }),
    ).not.toBeInTheDocument();

    await chooseIn(/^Notes/u, /^A value you type$/u);
    const typed = screen.getByRole("textbox", { name: /^Notes/u });
    expect(typed).toHaveFocus();
    await userEvent.type(typed, "Hi");
    await userEvent.clear(typed);
    expect(typed).toBeInTheDocument();
    await userEvent.type(typed, "Be brief");
    await press("Create");

    await startsSent();
    expect(host.create.mock.calls[0]?.[0].inputs).toEqual({
      notes: "Be brief",
    });
  });

  it("keeps the box of a saved value open while it is erased", async () => {
    flowWith({ inputs: [TICKET, NOTES] });
    host.get.mockResolvedValue({
      automation: detailOf(
        { fills: { inputs: { ticket: "id" }, launchText: null } },
        { inputs: { notes: "Be brief" } },
      ),
    });
    openAt(`/automations/${ID}/edit`);
    const typed = await screen.findByRole("textbox", { name: /^Notes/u });
    await userEvent.clear(typed);

    expect(typed).toBeInTheDocument();
    expect(typed).toHaveFocus();
  });

  it("forgets the typed value of an input left with nothing", async () => {
    flowWith({ inputs: [TICKET, NOTES] });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await chooseIn(/^Notes/u, /^A value you type$/u);
    await userEvent.type(
      screen.getByRole("textbox", { name: /^Notes/u }),
      "Be brief",
    );
    await chooseIn(/^Notes/u, /^Title$/u);
    await chooseIn(/^Notes/u, /^Nothing$/u);
    expect(
      screen.queryByRole("textbox", { name: /^Notes/u }),
    ).not.toBeInTheDocument();
    await press("Create");

    expect(await startsSent()).toMatchObject({
      fills: { inputs: { ticket: "ticket" }, launchText: null },
    });
    expect(host.create.mock.calls[0]?.[0].inputs).toEqual({});
  });

  it("offers nothing only where the flow can do without", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    const ticket = screen.getByRole("combobox", { name: /^Ticket/u });
    ticket.focus();
    await userEvent.keyboard("{Enter}");

    expect(
      await screen.findByRole("option", { name: "A value you type" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("option", { name: "Nothing" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the buttons of an optional choice in sight", async () => {
    flowWith({ inputs: [TICKET, { ...TEAM, required: false }] });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    expect(screen.getByRole("combobox", { name: /^Team/u })).toHaveTextContent(
      "A value you choose",
    );
    await userEvent.click(screen.getByRole("radio", { name: "api" }));
    await press("Create");
    await startsSent();
    expect(host.create.mock.calls[0]?.[0].inputs).toEqual({ team: "api" });
  });

  it("still asks for a value nothing fills", async () => {
    flowWith({ inputs: [TICKET, TEAM] });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await press("Create");

    expect(screen.getByRole("radio", { name: "api" })).toHaveFocus();
    expect(host.create).not.toHaveBeenCalled();
  });

  it("never offers to fill a secret, and says so", async () => {
    flowWith({ inputs: [TICKET, TOKEN] });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    expect(
      screen.queryByRole("combobox", { name: /^Token/u }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Token/u)).toBeVisible();
    expect(
      screen.getByText("What the tool finds never fills a secret."),
    ).toBeVisible();
  });

  it("fills the text a flow asks for with the title", async () => {
    flowWith({ launchAsk: "text", inputs: [] });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    expect(
      screen.getByRole("combobox", { name: /^What should it work on/u }),
    ).toHaveTextContent("Title");
    await press("Create");

    expect(await startsSent()).toMatchObject({
      fills: { inputs: {}, launchText: "title" },
    });
    expect(host.create.mock.calls[0]?.[0].launchText).toBeNull();
  });

  it("says that the tool no longer gives what filled an input", async () => {
    host.get.mockResolvedValue({
      automation: detailOf({
        fills: {
          inputs: { ticket: "key", details: "title" },
          launchText: null,
        },
      }),
    });
    openAt(`/automations/${ID}/edit`);
    await screen.findByText("Tickets that are ready to be worked on.");
    await press("Save");

    expect(
      screen.getByText(
        "tickets/ready no longer gives key. Choose something else.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("combobox", { name: /^Ticket/u })).toHaveFocus();
    expect(host.update).not.toHaveBeenCalled();
  });
});

describe("what names its tasks", () => {
  const NAMED =
    "Each run is a task named after the title of what the tool finds.";

  it("says the title does, and nothing of an organization in Personal", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    expect(screen.getByText(NAMED)).toBeVisible();
  });

  it("says that the organization in sight sees it", async () => {
    host.server.mockResolvedValue(CONNECTED_TO_NORTHWIND);
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    expect(
      await screen.findByText(
        `${NAMED} Your organization sees it, like the name of any task.`,
      ),
    ).toBeVisible();
    await press("On a schedule");
    expect(
      screen.queryByText(/Your organization sees/u),
    ).not.toBeInTheDocument();
  });
});

describe("what a run may do", () => {
  it("asks by default, whatever this person chose for their own tasks", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);

    expect(
      await screen.findByRole("button", { name: "Permissions: Ask" }),
    ).toBeVisible();
    expect(
      screen.getByText(/No step gets more permissions than this/u),
    ).toBeVisible();
    await press("Create");
    await startsSent();
    expect(host.create.mock.calls[0]?.[0]).not.toHaveProperty("agent");
  });

  it("takes Full access with a warning, and sends it", async () => {
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await userEvent.click(
      await screen.findByRole("button", { name: "Permissions: Ask" }),
    );
    await userEvent.click(
      await screen.findByRole("menuitemradio", { name: /^Full access/u }),
    );

    expect(
      screen.getByText(/In Full access, a misled agent can do anything/u),
    ).toBeVisible();
    await press("Create");
    await startsSent();
    expect(host.create.mock.calls[0]?.[0].agent).toMatchObject({
      id: "claude",
      permissionMode: "full-access",
    });
  });
});

describe("saving", () => {
  it("keeps an automation as it was through an edit of its name", async () => {
    const starts = {
      whose: { kind: "chosen" as const, people: ["u1", "u2"] },
      fills: { inputs: { ticket: "id" }, launchText: null },
      everyMinutes: 7,
    };
    host.get.mockResolvedValue({
      automation: detailOf(starts, { inputs: { details: "Keep it short" } }),
    });
    openAt(`/automations/${ID}/edit`);
    await screen.findByText("Tickets that are ready to be worked on.");

    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Fix tickets" },
    });
    await press("Save");

    await waitFor(() => {
      expect(host.update).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Fix tickets",
          inputs: { details: "Keep it short" },
          starts: expect.objectContaining(starts),
        }),
      );
    });
  });

  it("does not write down a default nobody typed, which would start the reading again", async () => {
    host.triggers.mockResolvedValue({
      tools: [
        {
          ...READY,
          inputs: [
            toolInput("column", { required: false, default: "Ready" }),
            toolInput("mine", { type: "switch", default: "true" }),
          ],
        },
      ],
    });
    host.get.mockResolvedValue({
      automation: detailOf({
        fills: {
          inputs: { ticket: "id", details: "title" },
          launchText: null,
        },
      }),
    });
    openAt(`/automations/${ID}/edit`);
    expect(
      await screen.findByRole("textbox", { name: /^column/u }),
    ).toHaveValue("Ready");
    await press("Save");

    await waitFor(() => {
      expect(host.update).toHaveBeenCalledOnce();
    });
    expect(host.update.mock.calls[0]?.[0].starts).toMatchObject({
      values: {},
    });
    expect(host.update.mock.calls[0]?.[0].starts).not.toHaveProperty(
      "values.column",
    );
  });

  it("shows what the host refused, with the form as it was", async () => {
    host.create.mockResolvedValue({
      automation: null,
      errors: { ...NO_ERRORS, flow: "missing" },
    });
    openAt(NEW);
    await startFromTool(/^tickets\/ready/u);
    await press("Everyone");
    await press("Create");
    await waitFor(() => {
      expect(host.action).toHaveBeenCalledOnce();
    });
    act(() => {
      host.action.mock.calls[0]?.[1].onAction();
    });

    expect(
      await screen.findByText(/fix-ticket is no longer there/u),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Everyone" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("says that something it does not know started it, never a cron", async () => {
    host.get.mockResolvedValue({
      automation: {
        ...detailOf(),
        automation: {
          ...TRIGGERED,
          starts: { kind: "schedule", cron: "0 0 30 2 *" },
          reading: null,
        },
      },
    });
    openAt(`/automations/${ID}/edit`);

    expect(
      await screen.findByText(
        /^Started by something this version of Verdikt does not know/u,
      ),
    ).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Cron" })).toHaveValue(
      "0 8 * * 1-5",
    );
  });
});

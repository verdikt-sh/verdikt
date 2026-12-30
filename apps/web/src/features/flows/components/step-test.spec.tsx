import type {
  ChangedStep,
  FlowChangesRead,
  FlowDetail,
  FlowStep,
  StartQuestion,
  StartCheck,
  StepTest,
  StepTestPrepared,
  StepTestTarget,
  TestStepInput,
  TrustStepTestInput,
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
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { HeaderSlotProvider } from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { FlowDetailContainer } from "~/features/flows/flow-detail.container";
import { FlowEditContainer } from "~/features/flows/flow-edit.container";

type Feed = { push: (test: StepTest) => void };

const host = vi.hoisted(() => ({
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail | null>>(),
  changes: vi.fn<(input: { id: string }) => Promise<FlowChangesRead>>(),
  testStep: vi.fn<(input: TestStepInput) => Promise<StepTest>>(),
  stepTest: vi.fn<(input: StepTestTarget) => Promise<StepTest | null>>(),
  prepare: vi.fn<(input: StepTestTarget) => Promise<StepTestPrepared | null>>(),
  trust: vi.fn<(input: TrustStepTestInput) => Promise<{ trusted: number }>>(),
  feeds: [] as { push: (test: StepTest) => void }[],
}));

async function* watched(signal: AbortSignal): AsyncGenerator<StepTest> {
  const waiting: StepTest[] = [];
  let wake: (() => void) | null = null;
  const feed: Feed = {
    push: (test) => {
      waiting.push(test);
      wake?.();
    },
  };
  host.feeds.push(feed);
  while (!signal.aborted) {
    const next = waiting.shift();
    if (next === undefined) {
      await new Promise<void>((resolve) => {
        wake = resolve;
        signal.addEventListener("abort", () => {
          resolve();
        });
      });
      wake = null;
    } else {
      yield next;
    }
  }
}

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      get: (input) => host.get(input),
      changes: (input) => host.changes(input),
      prepareStepTest: (input) => host.prepare(input),
      trustStepTest: (input) => host.trust(input),
    },
    script: {
      testStep: (input) => host.testStep(input),
      stepTest: async (input) => ({ test: await host.stepTest(input) }),
      watchStepTest: ((_input: unknown, options: { signal: AbortSignal }) =>
        watched(options.signal)) as never,
    },
  });
});

const ROOT = "/code/platform";
const SHIP_ID = `project:${ROOT}:ship`;

const DETAIL = `/flows/${encodeURIComponent(SHIP_ID)}`;

const RUNNING: StepTest = {
  flowId: SHIP_ID,
  stepId: "notify",
  script: "scripts/slack-post.sh",
  status: "running",
  failure: null,
  inputs: [
    { name: "channel", value: "#eng-ship", secret: false },
    { name: "text", value: "PR #482 is ready", secret: false },
  ],
  argument: "",
  from: { kind: "run", at: "2026-12-18T14:12:00.000Z" },
  secrets: ["SLACK_BOT_TOKEN"],
  startedAt: "2026-12-19T14:40:02.000Z",
  durationMs: null,
  exitCode: null,
  signal: null,
  log: {
    lines: [{ n: 1, stream: "out", text: "token •••• SLACK_BOT_TOKEN" }],
    dropped: 0,
  },
  outputs: [],
};

const PASSED: StepTest = {
  ...RUNNING,
  status: "passed",
  durationMs: 1800,
  exitCode: 0,
  log: {
    lines: [
      ...RUNNING.log.lines,
      { n: 2, stream: "out", text: "chat.postMessage #eng-ship ok" },
    ],
    dropped: 0,
  },
  outputs: [{ key: "sent", value: "1 message to #eng-ship" }],
};

const QUESTION: StartQuestion = {
  role: "flow",
  level: "project",
  root: ROOT,
  script: "scripts/slack-post.sh",
  reason: "new",
  fingerprint: "abc",
  content: "#!/bin/sh\nexit 0\n",
  diff: null,
};

function stepOf(
  step: Pick<FlowStep, "id" | "kind"> & Partial<FlowStep>,
): FlowStep {
  return {
    next: [{ answer: null, to: null }],
    skill: step.id,
    args: null,
    description: null,
    transition: "waits",
    model: null,
    effort: null,
    problem: null,
    place: null,
    takesLaunchText: false,
    agent: null,
    with: null,
    arguments: null,
    tools: [],
    confirm: false,
    ...step,
  };
}

const SHIP: FlowDetail = {
  id: SHIP_ID,
  token: "/ship",
  name: "ship",
  description: "Research then build.",
  level: "project",
  repoPath: ROOT,
  stepCount: 2,
  launchAsk: "nothing",
  onCheckout: false,
  launchable: true,
  problem: null,
  local: null,
  deletedLocally: false,
  labels: [],
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5f60718" },
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  modelsAsked: [],
  defaults: { model: null, effort: null, permissions: null, trustTools: false },
  agents: ["claude"],
  problemDetail: null,
  deletable: false,
  notReadyIn: [],
  localChanges: null,
  inputs: [],
  steps: [
    stepOf({ id: "plan", kind: "skill" }),
    stepOf({
      id: "notify",
      kind: "script",
      skill: "./scripts/slack-post.sh",
      description: "posts one message in Slack",
    }),
  ],
};

function changedOf(step: FlowStep, change: ChangedStep["change"]) {
  return {
    ...step,
    next: step.next.map((edge) => ({ ...edge, change: "same" as const })),
    change,
    linkChanged: false,
    diff: { added: 0, removed: 0, lines: [] },
  };
}

function preparedWith(questions: StartQuestion[]): StepTestPrepared {
  const check: StartCheck = {
    flow: "ship",
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions,
  };
  return {
    script: RUNNING.script,
    check,
    inputs: RUNNING.inputs,
    argument: "",
    from: { kind: "example" },
  };
}

beforeEach(() => {
  host.prepare.mockReset();
  host.prepare.mockResolvedValue(preparedWith([]));
  host.trust.mockReset();
  host.trust.mockResolvedValue({ trusted: 1 });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(256);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(16);
  host.feeds.length = 0;
  host.get.mockReset();
  host.get.mockResolvedValue(SHIP);
  host.changes.mockReset();
  host.testStep.mockReset();
  host.testStep.mockResolvedValue(RUNNING);
  host.stepTest.mockReset();
  host.stepTest.mockResolvedValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function node(step: string): HTMLElement | undefined {
  return screen
    .getAllByRole("button")
    .find((button) => button.getAttribute("data-step") === step);
}

async function openTest(): Promise<HTMLElement> {
  renderAt(DETAIL);
  await userEvent.click(
    await screen.findByRole("button", { name: "Test notify" }),
  );
  return screen.findByRole("region", { name: "Test notify" });
}

function renderAt(path: string): void {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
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
  const editRoute = createRoute({
    getParentRoute: () => appRoute,
    path: "/flows/$flowId/edit",
    component: () => <FlowEditContainer conversation={null} />,
  }).update({ id: "/flows/$flowId_/edit" } as never);
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows/$flowId",
          component: FlowDetailContainer,
        }),
        editRoute,
        createRoute({
          getParentRoute: () => appRoute,
          path: "/flows",
          component: () => <p>Flows</p>,
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/settings/secrets",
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
}

it("says on the page of a flow with task: false that it runs in the checkout", async () => {
  const flow = await host.get({ id: SHIP_ID });
  host.get.mockResolvedValue(
    flow === null ? null : { ...flow, onCheckout: true },
  );
  renderAt(DETAIL);

  expect(
    await screen.findByText(
      "platform · .verdikt/flows/ship.yaml · runs in your checkout",
    ),
  ).toBeVisible();
});

it("opens and closes the panel with Test, running nothing", async () => {
  const card = await openTest();
  expect(card).toHaveTextContent(
    "Runs the script for real, with the input of the last run or an example. You can change the input after.",
  );
  expect(card).not.toHaveTextContent("Input from an example");
  expect(within(card).queryByRole("textbox")).not.toBeInTheDocument();
  const test = screen.getByRole("button", { name: "Test notify" });
  expect(test).toHaveAttribute("aria-expanded", "true");

  await userEvent.click(test);

  expect(card).not.toBeInTheDocument();
  expect(test).toHaveAttribute("aria-expanded", "false");
  expect(host.testStep).not.toHaveBeenCalled();
});

it("says that a test could not be read, and lets it be tried again", async () => {
  host.prepare.mockRejectedValue(new Error("offline"));
  await openTest();

  expect(await screen.findByText("This test could not start.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /^Run test/u }));

  await vi.waitFor(() => {
    expect(host.prepare).toHaveBeenCalledTimes(2);
  });
  expect(screen.getAllByText("This test could not start.")).toHaveLength(1);
  expect(screen.getByRole("button", { name: /^Run test/u })).toBeEnabled();
  expect(host.testStep).not.toHaveBeenCalled();
});

it("closes the panel on Esc, then leaves the page on the next one", async () => {
  const card = await openTest();

  await userEvent.keyboard("{Escape}");
  expect(card).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Test notify" })).toHaveFocus();

  await userEvent.keyboard("{Escape}");
  expect(await screen.findByText("Flows")).toBeInTheDocument();
});

it("asks to approve a script never approved, then runs the test by itself", async () => {
  host.prepare.mockResolvedValue(preparedWith([QUESTION]));
  const card = await openTest();
  const run = await within(card).findByRole("button", { name: "Run test" });
  await vi.waitFor(() => {
    expect(run).toBeEnabled();
  });
  expect(card).not.toHaveTextContent("Needs you");

  await userEvent.click(run);
  await userEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Don't run",
    }),
  );
  expect(within(card).getByText("Needs you")).toBeVisible();
  expect(card).toHaveTextContent("Input from an example");
  expect(card).toHaveTextContent("./scripts/slack-post.sh is not approved yet");
  expect(
    within(card).queryByRole("button", { name: "Run test" }),
  ).not.toBeInTheDocument();
  expect(
    within(card).getByRole("button", { name: "Review and run" }),
  ).toHaveFocus();

  await userEvent.click(
    within(card).getByRole("button", { name: "Review and run" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("scripts/slack-post.sh");
  expect(host.testStep).not.toHaveBeenCalled();
  host.prepare.mockResolvedValue(preparedWith([]));
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Trust and run/u }),
  );

  await vi.waitFor(() => {
    expect(host.testStep).toHaveBeenCalledOnce();
  });
  expect(host.trust).toHaveBeenCalledWith({
    flowId: SHIP_ID,
    stepId: "notify",
    questions: [QUESTION],
  });
  expect(card).toHaveTextContent("Running");
  await vi.waitFor(() => {
    expect(within(card).getByRole("button", { name: /^Run/u })).toHaveFocus();
  });
});

it("runs a script step from its panel, then shows its live log and what it sent", async () => {
  const card = await openTest();
  await userEvent.click(
    await within(card).findByRole("button", { name: "Run test" }),
  );

  await vi.waitFor(() => {
    expect(host.testStep).toHaveBeenCalledWith({
      flowId: SHIP_ID,
      stepId: "notify",
      orgId: null,
      inputs: { channel: "#eng-ship", text: "PR #482 is ready" },
    });
  });
  await within(card).findByText("Running");
  expect(card).toHaveTextContent("Running");
  expect(card).toHaveTextContent("working tree · runs for real, as in a run");
  expect(within(card).getByRole("log")).toHaveTextContent(
    "token •••• SLACK_BOT_TOKEN",
  );
  await vi.waitFor(() => {
    expect(host.feeds).toHaveLength(1);
  });

  host.feeds[0]?.push(PASSED);

  expect(await within(card).findByText("Passed")).toBeInTheDocument();
  expect(within(card).getByLabelText("Test result")).toHaveTextContent(
    "exit 0 · 1.8 s",
  );
  expect(within(card).getByLabelText("What was sent")).toHaveTextContent(
    "sent 1 message to #eng-ship",
  );
  expect(
    within(card).queryByRole("button", { name: "Show more" }),
  ).not.toBeInTheDocument();
});

it("folds a long value of what was sent behind Show more", async () => {
  const text = "Merged the login fix.\nNext, the release notes.";
  host.stepTest.mockResolvedValue({
    ...PASSED,
    outputs: [{ key: "summary", value: text }],
  });
  const height = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get");
  height.mockReturnValue(300);
  onTestFinished(() => {
    height.mockRestore();
  });
  const card = await openTest();
  const sent = await within(card).findByLabelText("What was sent");
  const more = within(sent).getByRole("button", { name: "Show more" });
  const value = within(sent).getByText(/Merged the login fix/u);
  expect(value).toHaveClass("line-clamp-6");

  await userEvent.click(more);
  expect(value).not.toHaveClass("line-clamp-6");
  await userEvent.click(
    within(sent).getByRole("button", { name: "Show less" }),
  );
  expect(value).toHaveClass("line-clamp-6");
});

it("offers Test on a script step only", async () => {
  renderAt(DETAIL);

  await screen.findByRole("button", { name: "Test notify" });
  expect(
    screen.queryByRole("button", { name: "Test plan" }),
  ).not.toBeInTheDocument();
});

it("runs again with the fields as changed", async () => {
  host.stepTest.mockResolvedValue(PASSED);
  const card = await openTest();
  const channel = within(card).getByLabelText("channel");
  await userEvent.clear(channel);
  await userEvent.type(channel, "#eng-test");
  await userEvent.click(
    within(card).getByRole("button", { name: "Run again" }),
  );

  expect(host.testStep).toHaveBeenCalledWith({
    flowId: SHIP_ID,
    stepId: "notify",
    orgId: null,
    inputs: { channel: "#eng-test", text: "PR #482 is ready" },
  });
});

it("fails on a missing secret with a link to Settings › Secrets", async () => {
  host.stepTest.mockResolvedValue({
    ...RUNNING,
    status: "failed",
    failure: {
      kind: "secrets",
      missing: ["SLACK_BOT_TOKEN"],
      unreadable: false,
    },
    durationMs: 0,
    log: { lines: [], dropped: 0 },
  });
  await openTest();

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("SLACK_BOT_TOKEN is not set");
  expect(
    within(alert).getByRole("link", { name: "Settings › Secrets" }),
  ).toHaveAttribute("href", "/settings/secrets");
});

it("tests a script step from the right panel of Edit this flow, never a removed one", async () => {
  const [plan, notify] = SHIP.steps;
  if (plan === undefined || notify === undefined) {
    throw new Error("SHIP has two steps");
  }
  const gone = stepOf({ id: "post", kind: "script" });
  host.changes.mockResolvedValue({
    baseRef: "origin/main",
    base: {
      trustTools: null,
      steps: [
        changedOf(plan, "same"),
        changedOf(notify, "changed"),
        changedOf(gone, "removed"),
      ],
      count: { added: 0, changed: 1, removed: 1, linksChanged: 0 },
    },
    sinceRequest: null,
  });
  renderAt(`${DETAIL}/edit`);

  await vi.waitFor(() => {
    expect(node("notify")).toBeDefined();
  });
  await userEvent.click(node("post") as HTMLElement);
  expect(
    screen.queryByRole("button", { name: "Test post" }),
  ).not.toBeInTheDocument();

  await userEvent.click(node("notify") as HTMLElement);
  await userEvent.click(screen.getByRole("button", { name: "Test notify" }));

  const card = await screen.findByRole("region", { name: "Test notify" });
  await userEvent.click(
    await within(card).findByRole("button", { name: "Run test" }),
  );
  expect(await within(card).findByText("Running")).toBeVisible();
});

const LINE_COUNT = 5000;

async function openLongLog(count = LINE_COUNT): Promise<HTMLElement> {
  host.stepTest.mockResolvedValue({
    ...PASSED,
    log: {
      lines: Array.from({ length: count }, (_, index) => ({
        n: 15_000 + index,
        stream: "out" as const,
        text: `line ${String(15_000 + index)}`,
      })),
      dropped: 15_000,
    },
  });
  const card = await openTest();
  return within(card).findByRole("log", { name: "notify test log" });
}

function scrollTo(log: HTMLElement, top: number): void {
  log.scrollTop = top;
  fireEvent.scroll(log);
}

function select(from: Node, to: Node): void {
  act(() => {
    document.getSelection()?.setBaseAndExtent(from, 0, to, 1);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

it("mounts only the lines of a long log it shows, and reaches the last one", async () => {
  const log = await openLongLog();

  expect(within(log).getAllByText(/^line /u).length).toBeLessThan(60);
  expect(log).toHaveTextContent("… 15000 earlier lines");
  expect(log).toHaveTextContent("line 15000");
  scrollTo(log, LINE_COUNT * 16);

  expect(within(log).getByText("line 19999")).toBeInTheDocument();
  expect(within(log).queryByText("line 15000")).not.toBeInTheDocument();
});

it("keeps every line of a selection while it scrolls away, so a copy takes them all, and lets them go after", async () => {
  const log = await openLongLog();
  const first = within(log).getByText("line 15001");
  select(first, within(log).getByText("line 15003"));
  scrollTo(log, 3200);
  select(first, within(log).getByText("line 15200"));

  expect(within(log).getByText("line 15100")).toBeInTheDocument();
  expect(document.getSelection()?.toString()).toContain("line 15100");
  scrollTo(log, 40_000);
  expect(within(log).getByText("line 15001")).toBe(first);

  act(() => {
    document.getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
  });
  expect(within(log).queryByText("line 15001")).not.toBeInTheDocument();
});

it("keeps the line a click landed on while the log scrolls, so a shift-click far below selects from it", async () => {
  const log = await openLongLog();
  const clicked = within(log).getByText("line 15001");
  act(() => {
    document.getSelection()?.collapse(clicked, 0);
    document.dispatchEvent(new Event("selectionchange"));
  });
  scrollTo(log, 3200);

  expect(within(log).getByText("line 15001")).toBe(clicked);
  select(clicked, within(log).getByText("line 15200"));
  expect(document.getSelection()?.toString()).toContain("line 15100");
});

it("mounts the whole log for a selection of the whole page, so a copy takes every line", async () => {
  const log = await openLongLog(500);

  select(document.body, document.body);

  expect(within(log).getAllByText(/^line /u)).toHaveLength(500);
});

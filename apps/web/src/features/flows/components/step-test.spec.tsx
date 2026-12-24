import type {
  ChangedStep,
  FlowChangesRead,
  FlowDetail,
  FlowStep,
  StepTest,
  StepTestTarget,
  TestStepInput,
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
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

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
    variantStep: false,
    listInput: null,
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
  launchable: true,
  problem: null,
  local: null,
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5f60718" },
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  defaults: { model: null, effort: null, permissions: null },
  problemDetail: null,
  deletable: false,
  isNew: false,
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

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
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
  vi.unstubAllGlobals();
});

function node(step: string): HTMLElement | undefined {
  return screen
    .getAllByRole("button")
    .find((button) => button.getAttribute("data-step") === step);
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

it("tests a script step at once from its card, then shows its live log and what it sent", async () => {
  renderAt(DETAIL);

  await userEvent.click(
    await screen.findByRole("button", { name: "Test notify" }),
  );

  expect(host.testStep).toHaveBeenCalledWith({
    flowId: SHIP_ID,
    stepId: "notify",
    inputs: null,
  });
  const card = await screen.findByRole("region", { name: "Test notify" });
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
  renderAt(DETAIL);

  const card = await screen.findByRole("region", { name: "Test notify" });
  const channel = within(card).getByLabelText("channel");
  await userEvent.clear(channel);
  await userEvent.type(channel, "#eng-test");
  await userEvent.click(
    within(card).getByRole("button", { name: "Run again" }),
  );

  expect(host.testStep).toHaveBeenCalledWith({
    flowId: SHIP_ID,
    stepId: "notify",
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
  renderAt(DETAIL);

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("SLACK_BOT_TOKEN is not set");
  expect(
    within(alert).getByRole("link", { name: "Settings › Secrets" }),
  ).toHaveAttribute("href", "/settings/secrets");
});

it("refuses an unapproved script as a launch does", async () => {
  host.stepTest.mockResolvedValue({
    ...RUNNING,
    status: "failed",
    failure: { kind: "untrusted" },
    durationMs: 0,
    log: { lines: [], dropped: 0 },
  });
  renderAt(DETAIL);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "scripts/slack-post.sh is not approved yet",
  );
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

  expect(
    await screen.findByRole("region", { name: "Test notify" }),
  ).toHaveTextContent("Running");
});

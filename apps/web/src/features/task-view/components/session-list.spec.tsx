import type { Session, TaskCost, TaskRun, TaskRunStep } from "@repo/sdk";
import type * as ReactQuery from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as Tooltip from "~/components/ui/tooltip";
import type * as Component from "~/features/task-view/components/session-list";
import type * as SessionStatuses from "~/hooks/use-session-statuses";

let query: typeof ReactQuery;
let SessionList: typeof Component.SessionList;
let TooltipProvider: typeof Tooltip.TooltipProvider;
let hooks: typeof SessionStatuses;

beforeEach(async () => {
  vi.resetModules();
  ({ SessionList } =
    await import("~/features/task-view/components/session-list"));
  query = await import("@tanstack/react-query");
  ({ TooltipProvider } = await import("~/components/ui/tooltip"));
  hooks = await import("~/hooks/use-session-statuses");
});

type Showing = {
  sessions?: readonly Session[];
  taskOff?: boolean;
  disabledReason?: string | null;
  ended?: { state: "archived" | "gone"; memberName: string } | null;
  runs?: readonly TaskRun[];
  standalone?: boolean;
  note?: string | null;
  cost?: TaskCost | null;
};

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const NOW = new Date("2026-11-16T12:00:00.000Z");
const MISSING = "Needs Claude Code, which is not installed on this device.";

function session(
  id: string,
  more: Partial<Session> & Pick<Session, "title" | "lastActiveAt">,
): Session {
  return {
    id: `0190a4c0-0000-7000-9000-00000000000${id}`,
    status: "idle",
    markedUnread: false,
    state: "on",
    conversationMissing: false,
    agent: "claude",
    ...more,
  };
}

const PLAN = session("1", {
  title: "Plan the fix",
  lastActiveAt: "2026-11-16T09:00:00.000Z",
  state: "off",
});
const TESTS = session("2", {
  title: "Write the tests",
  lastActiveAt: "2026-11-16T11:55:00.000Z",
});
const REVIEW = session("3", {
  title: "Review the branch",
  lastActiveAt: "2026-11-16T11:59:30.000Z",
  status: "needs-input",
});

async function showList({
  sessions = [PLAN, TESTS, REVIEW],
  taskOff = false,
  disabledReason = null,
  ended = null,
  runs = [],
  standalone = false,
  note = null,
  cost = null,
}: Showing = {}): Promise<HTMLElement> {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <SessionList
          taskId={TASK_ID}
          sessions={sessions}
          taskOff={taskOff}
          newSessionDisabledReason={disabledReason}
          ended={ended}
          runs={runs}
          shown={runs.at(-1) ?? null}
          now={NOW}
          standalone={standalone}
          note={note}
          cost={cost}
        />
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <query.QueryClientProvider client={new query.QueryClient()}>
      <RouterProvider router={router} />
    </query.QueryClientProvider>,
  );
  return screen.findByRole("region", { name: "Sessions" });
}

function stepIn(seq: number, sessionId: string | null): TaskRunStep {
  return {
    agent: sessionId === null ? null : "claude",
    workflow: null,
    seq,
    stepId: `step-${String(seq)}`,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    kept: false,
    variants: null,
    keepFailure: null,
    status: "success",
    target:
      sessionId === null
        ? { kind: "step", runId: "run-1", seq }
        : { kind: "session", sessionId },
    item: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    sub: null,
  };
}

function runOf(steps: TaskRunStep[], runId = "run-1"): TaskRun {
  return {
    agent: "claude",
    taskId: TASK_ID,
    runId,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: steps.length - 1,
    stepCount: 4,
    outputs: [],
    steps,
  };
}

function lines(section: HTMLElement): string[] {
  return within(within(section).getByRole("list"))
    .getAllByRole("link")
    .map((link) => link.textContent ?? "");
}

it("says what a session cost before its last activity, and nothing beside one that cost nothing", async () => {
  const list = await showList({
    sessions: [PLAN, TESTS],
    cost: {
      total: { usd: 3, notKnown: [] },
      runs: [],
      steps: [],
      sessions: [
        { sessionId: PLAN.id, amount: { usd: 3, notKnown: [] } },
        { sessionId: TESTS.id, amount: { usd: 0, notKnown: [] } },
      ],
    },
  });

  expect(
    within(list).getByRole("link", { name: /Plan the fix/ }),
  ).toHaveTextContent("Plan the fixCost $3.00Last activity");
  expect(
    within(list).getByRole("link", { name: /Write the tests/ }),
  ).not.toHaveTextContent("Cost");
});

it("lists the task's sessions, the most recently active first, each with its age, and counts them", async () => {
  const section = await showList();

  expect(within(section).getByText("3")).toBeInTheDocument();
  expect(lines(section)).toEqual([
    "Review the branchLast activity now",
    "OnWrite the testsLast activity 5m",
    "OffPlan the fixLast activity 3h",
  ]);
});

it("links each session to its own screen", async () => {
  const section = await showList();

  expect(
    within(section).getByRole("link", { name: /Write the tests/u }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/sessions/${TESTS.id}`);
});

it("asks for the wake of the session whose line is clicked", async () => {
  const { takeWake } = await import("~/lib/session-wake");
  const section = await showList();

  fireEvent.click(within(section).getByRole("link", { name: /Plan the fix/u }));

  expect(takeWake(PLAN.id)).toBe(true);
  expect(takeWake(TESTS.id)).toBe(false);
});

it("marks an idle session On or Off, and a session that needs the user by its glyph", async () => {
  const section = await showList();
  const [review, tests, plan] = within(
    within(section).getByRole("list"),
  ).getAllByRole("link");

  expect(review).not.toHaveTextContent(/On|Off/u);
  expect(tests).toHaveTextContent(/^On/u);
  expect(plan).toHaveTextContent(/^Off/u);
  expect(plan).toHaveAttribute("data-off", "true");
  expect(tests).not.toHaveAttribute("data-off");
});

it("ends with New session, and says that a new session turns a task that is off back on", async () => {
  const section = await showList({ taskOff: true });

  expect(
    within(section).getByRole("link", { name: "New session" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
  expect(
    within(section).getByText("A new session turns the task back on."),
  ).toBeInTheDocument();
});

it("greys every idle session of a task that is off, whatever its own state", async () => {
  const section = await showList({ taskOff: true });
  const [, tests] = within(within(section).getByRole("list")).getAllByRole(
    "link",
  );

  expect(tests).toHaveTextContent(/^Off/u);
  expect(tests).toHaveAttribute("data-off", "true");
});

it("says nothing about turning back on for a task that is on", async () => {
  const section = await showList();

  expect(
    within(section).queryByText("A new session turns the task back on."),
  ).not.toBeInTheDocument();
});

it("shows no list but New session for a task with no session", async () => {
  const section = await showList({ sessions: [] });

  expect(within(section).getByText("0")).toBeInTheDocument();
  expect(within(section).queryByRole("list")).not.toBeInTheDocument();
  expect(
    within(section).getByRole("link", { name: "New session" }),
  ).toBeInTheDocument();
});

it("greys New session out, with no link, when Claude Code is missing", async () => {
  const section = await showList({ disabledReason: MISSING });

  expect(
    within(section).queryByRole("link", { name: "New session" }),
  ).not.toBeInTheDocument();
  expect(
    within(section).getByRole("button", { name: "New session" }),
  ).toHaveAttribute("aria-disabled", "true");
});

it("shows the status the stream gives a session over the listed one", async () => {
  const section = await showList();
  const { replace } = renderHook(() => hooks.useSessionStatusActions()).result
    .current;

  act(() => {
    replace([
      {
        sessionId: TESTS.id,
        status: "working",
        markedUnread: false,
        silent: false,
      },
      {
        sessionId: REVIEW.id,
        status: "idle",
        markedUnread: false,
        silent: false,
      },
    ]);
  });

  const review = within(section).getByRole("link", { name: /Review/u });
  const tests = within(section).getByRole("link", { name: /Write/u });
  expect(within(tests).getByRole("img", { name: "Working" })).toBeVisible();
  expect(review).toHaveTextContent(/^On/u);
  expect(within(review).queryByRole("img")).not.toBeInTheDocument();
});

it.each([
  ["archived", "Léa Moreau archived this task."],
  ["gone", "Léa Moreau removed this task."],
] as const)(
  "offers no new session once the member task is %s, and keeps its sessions readable",
  async (state, said) => {
    const section = await showList({
      taskOff: true,
      ended: { state, memberName: "Léa Moreau" },
    });

    expect(lines(section)).toHaveLength(3);
    expect(
      within(section).queryByRole("link", { name: "New session" }),
    ).not.toBeInTheDocument();
    expect(
      within(section).queryByRole("button", { name: "New session" }),
    ).not.toBeInTheDocument();
    expect(
      within(section).getByText(said, { exact: false }),
    ).toBeInTheDocument();
    expect(
      within(section).queryByText("A new session turns the task back on."),
    ).not.toBeInTheDocument();
  },
);

it("lists only the sessions outside the flow run, counts them, and says how many sessions are in the flow", async () => {
  const section = await showList({
    runs: [runOf([stepIn(0, PLAN.id), stepIn(1, null), stepIn(2, REVIEW.id)])],
  });

  expect(lines(section)).toEqual(["OnWrite the testsLast activity 5m"]);
  expect(within(section).getByText("1")).toBeInTheDocument();
  expect(section).toHaveTextContent("2 sessions of /ship are in the flow");
});

it("says a single session of the flow is in the flow", async () => {
  const section = await showList({
    runs: [runOf([stepIn(0, PLAN.id), stepIn(1, PLAN.id)])],
  });

  expect(section).toHaveTextContent("1 session of /ship is in the flow");
});

it("hides the sessions of every run of the task, and counts each of them in the flow", async () => {
  const section = await showList({
    runs: [
      runOf([stepIn(0, PLAN.id)], "run-0"),
      runOf([stepIn(0, REVIEW.id)], "run-1"),
    ],
  });

  expect(lines(section)).toEqual(["OnWrite the testsLast activity 5m"]);
  expect(section).toHaveTextContent("2 sessions of /ship are in the flow");
});

it("says nothing about the flow for a task with no run", async () => {
  const without = await showList();
  expect(without).not.toHaveTextContent("in the flow");
});

it("says nothing about the flow for a run whose steps ran only scripts", async () => {
  const section = await showList({ runs: [runOf([stepIn(0, null)])] });

  expect(section).not.toHaveTextContent("in the flow");
  expect(lines(section)).toHaveLength(3);
});

it("names the button New standalone session when a session starts outside a flow, and says under it where it runs", async () => {
  const section = await showList({
    standalone: true,
    note: "Runs on your machine.",
  });

  expect(section).toHaveTextContent(
    /New standalone sessionRuns on your machine\.$/u,
  );

  expect(
    within(section).getByRole("link", { name: "New standalone session" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
  expect(
    within(section).queryByRole("link", { name: "New session" }),
  ).not.toBeInTheDocument();
});

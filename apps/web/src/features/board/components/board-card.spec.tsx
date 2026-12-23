import type { Card, Task } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { BoardCard } from "~/features/board/components/board-card";
import { useBoardWrites } from "~/features/board/stores/board";
import { outputStateQuery, taskListQuery } from "~/lib/host-queries";
import type { OutputChipEntry } from "~/lib/output-chips";
import { rememberLastSession } from "~/lib/task-panels";

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({}),
);

const SESSION = "0190a4c0-0000-7000-9000-0000000000aa";

const NOW = new Date("2026-11-25T12:00:00.000Z");

function myTask(id: string): Task {
  return {
    id,
    title: "Fix the login redirect",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [
      {
        id: SESSION,
        title: "Write the tests",
        status: "idle",
        markedUnread: false,
        state: "on",
        lastActiveAt: "2026-11-25T11:00:00.000Z",
        conversationMissing: false,
      },
    ],
    repoName: "platform",
    branch: null,
    worktree: { kind: "worktree", status: "ready", path: "/w", failure: null },
    state: "on",
  };
}

function card(changes: Partial<Card>): Card {
  return {
    taskId: "t-1",
    memberId: "lea",
    title: "Fix the login redirect",
    documents: 3,
    openComments: 0,
    activity: null,
    changedAt: "2026-11-25T11:56:00.000Z",
    ...changes,
  };
}

function lay(laid: Card): void {
  const { result, unmount } = renderHook(() => useBoardWrites());
  act(() => {
    result.current.replace({
      members: [{ id: "lea", name: "Léa Moreau", you: false }],
      cards: [laid],
    });
  });
  unmount();
}

async function renderCard({
  mine = false,
  taskId = "t-1",
  outputs = [],
  queryClient = new QueryClient(),
}: {
  mine?: boolean;
  taskId?: string;
  outputs?: OutputChipEntry[];
  queryClient?: QueryClient;
} = {}) {
  const rootRoute = createRootRoute({
    component: () => (
      <main aria-label="Board">
        <BoardCard taskId={taskId} mine={mine} outputs={outputs} />
      </main>
    ),
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [myTask(taskId)],
    flowConversations: [],
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/board" }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/board/tasks/$taskId",
      }),
      createRoute({ getParentRoute: () => rootRoute, path: "/tasks/$taskId" }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/sessions/$sessionId",
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/board"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("main", { name: "Board" });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function prOutput(key: string): OutputChipEntry {
  return {
    runId: "run",
    seq: 3,
    stepId: "open-pr",
    stepIndex: 2,
    output: {
      key,
      value: "https://github.com/acme/app/pull/482",
      type: "url",
      refresh: "./scripts/pr-status.sh",
      show: true,
    },
  };
}

it("shows two outputs of my task with their last known state, and counts the rest", async () => {
  lay(card({}));
  const queryClient = new QueryClient();
  queryClient.setQueryData(
    outputStateQuery({ runId: "run", seq: 3, key: "pr_url" }).queryKey,
    {
      answer: {
        kind: "state",
        state: {
          label: "#482",
          state: "Open",
          tone: "ok",
          checks: null,
          rows: [],
        },
        at: "2026-11-25T11:59:40.000Z",
      },
    },
  );
  await renderCard({
    mine: true,
    queryClient,
    outputs: [prOutput("pr_url"), prOutput("preview"), prOutput("docs")],
  });

  const link = screen.getByRole("link");
  expect(link).toHaveTextContent("pr_url: #482Good: Open");
  expect(link).toHaveTextContent("preview: github.com/acme/app/pull/482");
  expect(
    within(link).getByRole("img", { name: "1 more output" }),
  ).toHaveTextContent("+1");
  expect(link).not.toHaveTextContent("docs:");
});

it("shows the title, the documents and the age of a card", async () => {
  lay(card({}));
  await renderCard();

  const link = screen.getByRole("link");
  expect(link).toHaveTextContent("Fix the login redirect");
  expect(link).toHaveTextContent("3 documents");
  expect(screen.getByTitle("Last modified")).toHaveTextContent("4m");
});

it("says document in the singular for one", async () => {
  lay(card({ documents: 1 }));
  await renderCard();

  expect(screen.getByRole("link")).toHaveTextContent("1 document");
  expect(screen.getByRole("link")).not.toHaveTextContent("1 documents");
});

it("shows open comments only when there are some", async () => {
  lay(card({ openComments: 0 }));
  await renderCard();

  expect(
    screen.queryByRole("img", { name: /open comment/u }),
  ).not.toBeInTheDocument();
});

it("counts the open comments", async () => {
  lay(card({ openComments: 2 }));
  await renderCard();

  expect(
    screen.getByRole("img", { name: "2 open comments" }),
  ).toHaveTextContent("2");
});

it("gives the day instead of the age from two days on", async () => {
  lay(card({ changedAt: "2026-11-13T09:00:00.000Z" }));
  await renderCard();

  expect(screen.getByTitle("Last modified")).toHaveTextContent("13 Nov");
});

it("leads a colleague's card to the member task screen", async () => {
  lay(card({}));
  await renderCard();

  expect(screen.getByRole("link")).toHaveAttribute("href", "/board/tasks/t-1");
});

it("leads my own card to my task screen", async () => {
  lay(card({}));
  await renderCard({ mine: true });

  expect(screen.getByRole("link")).toHaveAttribute("href", "/tasks/t-1");
});

it("leads my own card to the session I was last on in the task", async () => {
  rememberLastSession("t-2", SESSION);
  lay(card({ taskId: "t-2" }));
  await renderCard({ mine: true, taskId: "t-2" });

  expect(screen.getByRole("link")).toHaveAttribute(
    "href",
    `/tasks/t-2/sessions/${SESSION}`,
  );
});

it("renders nothing for a card the board no longer holds", async () => {
  lay(card({}));
  await renderCard({ taskId: "t-gone" });

  expect(screen.getByRole("main", { name: "Board" })).toBeEmptyDOMElement();
});

const RUNNING = {
  name: "ship",
  personal: false,
  status: "running",
  step: "review",
  round: 2,
  index: 4,
  count: 8,
} as const;

function activity(changes: Partial<NonNullable<Card["activity"]>>) {
  return {
    flow: null,
    sessions: 0,
    working: 0,
    needsInput: 0,
    failed: 0,
    unread: 0,
    ...changes,
  };
}

it("shows no activity line on a task with no flow and no session", async () => {
  lay(card({ activity: activity({}) }));
  await renderCard();

  expect(screen.queryByTestId("card-activity")).not.toBeInTheDocument();
});

it("shows the flow, its step and round, and where the run is in its steps", async () => {
  lay(card({ activity: activity({ flow: RUNNING, sessions: 1, working: 1 }) }));
  await renderCard();

  const line = screen.getByTestId("card-activity");
  expect(line).toHaveTextContent("/ship");
  expect(line).toHaveTextContent("review · round 2");
  expect(screen.getByRole("img", { name: "Working" })).toBeInTheDocument();
  expect(
    within(screen.getByRole("img", { name: "step 5 of 8" })).getAllByTestId(
      "step-dot",
    ),
  ).toHaveLength(8);
});

it("says a flow failed on its step, in red", async () => {
  lay(
    card({
      activity: activity({
        flow: { ...RUNNING, name: "hotfix", status: "failed", round: 0 },
      }),
    }),
  );
  await renderCard();

  expect(screen.getByTestId("card-activity")).toHaveTextContent(
    "review failed",
  );
  expect(screen.getByRole("img", { name: "Failed" })).toBeInTheDocument();
});

it("says a flow waits for input on its step", async () => {
  lay(
    card({
      activity: activity({
        flow: { ...RUNNING, status: "waiting", step: "ask", round: 0 },
      }),
    }),
  );
  await renderCard();

  expect(screen.getByTestId("card-activity")).toHaveTextContent(
    "ask · waiting for input",
  );
  expect(screen.getByRole("img", { name: "Needs input" })).toBeInTheDocument();
});

it("says a suspended flow is suspended on its step, as the task page does", async () => {
  lay(
    card({
      activity: activity({
        flow: { ...RUNNING, status: "suspended", step: "review", round: 1 },
      }),
    }),
  );
  await renderCard();

  expect(screen.getByTestId("card-activity")).toHaveTextContent(
    "review · suspended",
  );
});

it("says a finished flow is done", async () => {
  lay(
    card({
      activity: activity({
        flow: { ...RUNNING, status: "success", step: null, index: 8 },
      }),
    }),
  );
  await renderCard();

  expect(screen.getByTestId("card-activity")).toHaveTextContent("/shipdone");
});

it("names another member's personal flow only as a personal flow", async () => {
  lay(
    card({
      activity: activity({
        flow: { ...RUNNING, name: null, personal: true, step: null },
      }),
    }),
  );
  await renderCard();

  const line = screen.getByTestId("card-activity");
  expect(line).toHaveTextContent("A personal flow");
  expect(line).not.toHaveTextContent("/");
});

it("counts the sessions of a task with no flow, and those working", async () => {
  lay(card({ activity: activity({ sessions: 2, working: 1 }) }));
  await renderCard();

  expect(screen.getByTestId("card-activity")).toHaveTextContent(
    "2 sessions · 1 working",
  );
});

it("puts my unread sessions first after a failure or a question", async () => {
  lay(card({ activity: activity({ sessions: 3, working: 1, unread: 1 }) }));
  await renderCard({ mine: true });

  expect(screen.getByTestId("card-activity")).toHaveTextContent(
    "3 sessions · 1 unread",
  );
  expect(screen.getByRole("img", { name: "Unread" })).toBeInTheDocument();
});

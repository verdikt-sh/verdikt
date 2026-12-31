import type { FlowRun, Session, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { useFlowRunFeed } from "~/api/flow.queries";
import { HeaderSlotProvider } from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SessionWorkContainer } from "~/features/task-work/session-work.container";
import { taskListQuery } from "~/lib/host-queries";
import { leavePutDownTask } from "~/lib/put-down-task";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const FIRST = "0190a4c0-0000-7000-9000-000000000001";
const SECOND = "0190a4c0-0000-7000-9000-000000000002";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<TaskList>>(),
  run: vi.fn<(input: { sessionId: string }) => Promise<FlowRun | null>>(),
  watchRuns:
    vi.fn<
      () => Promise<AsyncGenerator<{ sessionId: string; taskId: string }>>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: {
      list: host.list,
      restoreRun: () => Promise.resolve({ run: null, next: 0 }),
      worktreePresence: () => new Promise(() => undefined),
    },
    flow: {
      run: host.run,
      watchRuns: host.watchRuns,
      taskRuns: () => Promise.resolve({ runs: [] }),
    },
    script: {
      get: () =>
        Promise.resolve({
          taskId: TASK_ID,
          script: "launch",
          repoName: "platform",
          worktree: "~/Verdikt/worktrees/platform/fix-the-login",
          file: ".verdikt/launch.sh",
          port: 4310,
          state: {
            status: "passed",
            question: null,
            runningSince: null,
            end: null,
          },
          lines: [],
          dropped: 0,
          next: 0,
        }),
    },
  };
  return fakeHost(client as never);
});

const RUN: FlowRun = {
  runId: "run-1",
  status: "running",
  flowName: "ship",
  steps: ["research", "implement"].map((skill) => ({
    kind: "skill" as const,
    id: skill,
    skill,
    version: null,
    args: null,
    prompt: `/${skill}`,
    transition: "goes-on" as const,
    status: null,
    round: 0,
  })),
  seq: 0,
  stepIndex: 0,
  round: 0,
  missing: [],
  stop: null,
  conflict: null,
  suspension: null,
  answer: null,
  paused: false,
  done: false,
  upcoming: 1,
  next: null,
  parent: null,
  source: null,
  continues: false,
  skipTo: [],
  reruns: [],
};

function sessionOf(id: string): Session {
  return {
    id,
    title: "Write the tests",
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function listWith(...sessionIds: string[]): TaskList {
  return {
    tasks: [
      {
        id: TASK_ID,
        title: "Fix the login",
        orgId: null,
        pinned: false,
        pickedUp: null,
        sessions: sessionIds.map(sessionOf),
        repoName: "platform",
        branch: "ada/fix-the-login",
        worktree: {
          kind: "worktree",
          status: "ready",
          path: "/Users/me/Verdikt/worktrees/platform/fix-the-login",
          failure: null,
        },
        state: "on",
      },
    ],
    flowConversations: [],
    toolConversations: [],
  };
}

function App() {
  useFlowRunFeed();
  return (
    <TooltipProvider>
      <HeaderSlotProvider>
        <Outlet />
      </HeaderSlotProvider>
    </TooltipProvider>
  );
}

function openFirstSession() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, listWith(FIRST));
  const rootRoute = createRootRoute({ component: App });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: Outlet,
  });
  const session = createRoute({
    getParentRoute: () => app,
    path: "/tasks/$taskId/sessions/$sessionId",
    beforeLoad: ({ params }) =>
      leavePutDownTask({ context: { queryClient }, params }),
    component: function SessionShown() {
      const { sessionId } = session.useParams();
      return (
        <SessionWorkContainer
          terminal={<p>{`The terminal of ${sessionId}`}</p>}
          kept={null}
        />
      );
    },
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([app.addChildren([session])]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/sessions/${FIRST}`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

it("keeps the session on screen while it follows the flow into one the task list lacks, then opens it", async () => {
  const moved = Promise.withResolvers<void>();
  const listed = Promise.withResolvers<TaskList>();
  let next: FlowRun["next"] = null;
  host.list.mockResolvedValueOnce(listWith(FIRST));
  host.list.mockReturnValue(listed.promise);
  host.run.mockImplementation(({ sessionId }) =>
    Promise.resolve(sessionId === FIRST ? { ...RUN, next } : null),
  );
  host.watchRuns.mockResolvedValue(
    (async function* moving() {
      await moved.promise;
      yield { sessionId: FIRST, taskId: TASK_ID };
      yield { sessionId: SECOND, taskId: TASK_ID };
      await new Promise(() => undefined);
    })(),
  );
  const router = openFirstSession();
  await screen.findByText(`The terminal of ${FIRST}`);
  await screen.findByRole("region", { name: "Session" });
  await waitFor(() => {
    expect(host.run).toHaveBeenCalledWith({ sessionId: FIRST });
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  next = { kind: "session", sessionId: SECOND };
  moved.resolve();
  await waitFor(() => {
    expect(router.latestLocation.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${SECOND}`,
    );
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  expect(screen.queryByText("Page not found")).not.toBeInTheDocument();
  expect(screen.getByText(`The terminal of ${FIRST}`)).toBeInTheDocument();

  listed.resolve(listWith(FIRST, SECOND));
  expect(
    await screen.findByText(`The terminal of ${SECOND}`),
  ).toBeInTheDocument();
});

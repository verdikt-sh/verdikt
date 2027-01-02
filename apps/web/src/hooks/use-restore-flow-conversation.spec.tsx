import type { RestoredTask, RestoreOutcome, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useTaskList } from "~/api/task.queries";
import { useRestoreFlowConversation } from "~/hooks/use-restore-flow-conversation";
import { takeWake } from "~/lib/session-wake";

const TALK = "0190a4c0-0000-7000-8000-000000000003";
const SESSION = "0190a4c0-0000-7000-9000-000000000003";
const SHIP = "project:/code/platform:ship";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<TaskList>>(),
  restore: vi.fn<() => Promise<RestoredTask>>(),
  restoreSettled: vi.fn<() => Promise<RestoreOutcome>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    task: {
      list: () => host.list(),
      restore: () => host.restore(),
      restoreSettled: () => host.restoreSettled(),
    },
  });
});

const RESTORED: RestoredTask = {
  task: {
    id: TALK,
    title: "Change /ship: add a judge step",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: "main",
    worktree: {
      kind: "checkout",
      status: "ready",
      path: "/code/platform",
      failure: null,
    },
    state: "off",
  },
  sessionId: SESSION,
};

function Restorer() {
  useTaskList();
  const restore = useRestoreFlowConversation();
  return (
    <button
      type="button"
      onClick={() => {
        restore({ id: TALK, flowId: SHIP });
      }}
    >
      Undo
    </button>
  );
}

beforeEach(() => {
  host.list.mockReset();
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  host.restore.mockResolvedValue(RESTORED);
});

it("wakes the conversation it brings back, and reads it again once the host is done", async () => {
  const done = Promise.withResolvers<RestoreOutcome>();
  host.restoreSettled.mockReturnValue(done.promise);
  const root = createRootRoute({ component: Restorer });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/flows/$flowId/edit" }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));

  await vi.waitFor(() => {
    expect(host.restoreSettled).toHaveBeenCalledTimes(1);
  });
  expect(router.state.location.search).toEqual({ conversation: TALK });
  expect(takeWake(SESSION)).toBe(true);
  const reads = host.list.mock.calls.length;

  done.resolve({
    outcome: "done",
    path: null,
    shown: null,
    step: null,
    conflict: null,
  });
  await vi.waitFor(() => {
    expect(host.list.mock.calls.length).toBeGreaterThan(reads);
  });
});

import type { Task } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useTurnTaskWithNotice } from "~/hooks/use-turn-task";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  turnTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn<(code: string) => void>(),
  notifySaveRefused: vi.fn<() => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () => host.list(),
      turn: (input: unknown) => host.turnTask(input),
    },
    script: { get: () => host.list() },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifySaveRefused: host.notifySaveRefused,
    notifyFailure: failureNoticeOn(host.notify),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const TASK: Task = {
  id: TASK_ID,
  title: "Fix the login",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: null,
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/repos/platform",
    failure: null,
  },
  state: "off",
};

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function turner() {
  return renderHook(() => useTurnTaskWithNotice(), { wrapper }).result.current;
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
});

it("says the task is turning on, and asks the host", async () => {
  host.turnTask.mockResolvedValue(null);
  const turn = turner();

  act(() => {
    turn({ taskId: TASK_ID, state: "on" });
  });

  expect(host.notify).toHaveBeenCalledWith("TASK.TURNING_ON");
  await vi.waitFor(() => {
    expect(host.turnTask).toHaveBeenCalledWith({
      taskId: TASK_ID,
      state: "on",
    });
  });
});

it("says the task is turned off", () => {
  host.turnTask.mockReturnValue(new Promise(() => undefined));
  const turn = turner();

  act(() => {
    turn({ taskId: TASK_ID, state: "off" });
  });

  expect(host.notify).toHaveBeenCalledWith("TASK.TURNED_OFF");
});

it("says the change was not saved when the host refuses", async () => {
  host.turnTask.mockRejectedValue(new Error("refused"));
  const turn = turner();

  act(() => {
    turn({ taskId: TASK_ID, state: "on" });
  });

  await vi.waitFor(() => {
    expect(host.notifySaveRefused).toHaveBeenCalledOnce();
  });
});

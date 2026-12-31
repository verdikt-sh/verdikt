import type { Session, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useRenameSession } from "~/api/session-title.mutations";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  rename: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: { list: () => host.list() },
    session: { rename: (input: unknown) => host.rename(input) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const OTHER_ID = "0190a4c0-0000-7000-9000-000000000002";

let queryClient: QueryClient;

function session(id: string, state: Session["state"]): Session {
  return {
    id,
    title: id,
    status: "idle",
    markedUnread: false,
    state,
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function list(
  taskState: "on" | "off",
  sessions = [session(SESSION_ID, "off"), session(OTHER_ID, "off")],
): TaskList {
  return {
    tasks: [
      {
        id: TASK_ID,
        title: "Fix the login",
        orgId: null,
        pinned: false,
        pickedUp: null,
        sessions,
        repoName: "platform",
        branch: null,
        worktree: {
          kind: "worktree",
          status: "ready",
          path: "/repos/platform",
          failure: null,
        },
        state: taskState,
      },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
}

beforeEach(() => {
  host.list.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.rename.mockReset();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function shown(): TaskList | undefined {
  return queryClient.getQueryData<TaskList>(taskListQuery().queryKey);
}

function titles(): (string | undefined)[] {
  return shown()?.tasks[0]?.sessions.map((one) => one.title) ?? [];
}

describe("useRenameSession", () => {
  it("shows the new title at once, by the rule of a title, and sends the session and its title", async () => {
    queryClient.setQueryData(taskListQuery().queryKey, list("on"));
    const answer = Promise.withResolvers<null>();
    host.rename.mockReturnValue(answer.promise);
    const { result } = renderHook(() => useRenameSession(), { wrapper });

    act(() => {
      result.current.mutate({
        taskId: TASK_ID,
        sessionId: SESSION_ID,
        title: "Safari login\nmore",
      });
    });

    await vi.waitFor(() => {
      expect(titles()).toEqual(["Safari login", OTHER_ID]);
    });
    expect(host.rename).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      title: "Safari login\nmore",
    });
    expect(shown()?.tasks[0]?.title).toBe("Fix the login");
    await act(async () => {
      answer.resolve(null);
      await answer.promise;
    });
  });

  it("puts the old title back when the host refuses, unless it changed meanwhile", async () => {
    queryClient.setQueryData(taskListQuery().queryKey, list("on"));
    host.rename.mockRejectedValue(new Error("refused"));
    const { result } = renderHook(() => useRenameSession(), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync({
          taskId: TASK_ID,
          sessionId: SESSION_ID,
          title: "Safari login",
        })
        .catch(() => undefined);
    });
    expect(titles()).toEqual([SESSION_ID, OTHER_ID]);

    const answer = Promise.withResolvers<null>();
    host.rename.mockReturnValue(answer.promise);
    act(() => {
      result.current.mutate({
        taskId: TASK_ID,
        sessionId: SESSION_ID,
        title: "Safari login",
      });
    });
    await vi.waitFor(() => {
      expect(titles()).toEqual(["Safari login", OTHER_ID]);
    });
    queryClient.setQueryData(taskListQuery().queryKey, (current?: TaskList) =>
      current === undefined
        ? current
        : list("on", [
            { ...session(SESSION_ID, "off"), title: "Short title" },
            session(OTHER_ID, "off"),
          ]),
    );
    await act(async () => {
      answer.reject(new Error("refused"));
      await answer.promise.catch(() => undefined);
    });

    expect(titles()).toEqual(["Short title", OTHER_ID]);
  });
});

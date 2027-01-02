import type { MemberTaskView } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { CONNECTED_TO_NORTHWIND, NORTHWIND_ID } from "~/__tests__/server-state";
import { useMemberTask } from "~/api/member-task.queries";
import { useMemberDocumentPath } from "~/api/team.queries";
import { serverQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  status: { current: "connected" },
  task: vi.fn<(input: unknown) => Promise<unknown>>(),
  documentPath: vi.fn<(input: unknown) => Promise<{ path: string | null }>>(),
  watchTask:
    vi.fn<
      (
        input: unknown,
        options?: { signal?: AbortSignal },
      ) => Promise<AsyncIterable<unknown>>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => new Promise(() => undefined) },
    team: {
      task: (input: unknown) => host.task(input),
      documentPath: (input: unknown) => host.documentPath(input),
      watchTask: (input: unknown, options?: { signal?: AbortSignal }) =>
        host.watchTask(input, options),
    },
  };
  return {
    hostConnectionStatus: () => host.status.current,
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000042";

let queryClient: QueryClient;

function view(title: string, next: number): MemberTaskView {
  return {
    task: {
      taskId: TASK_ID,
      title,
      repoName: "platform",
      repoRemote: null,
      branch: "lea/sso",
      createdAt: "2026-11-20T10:00:00.000Z",
      archivedAt: null,
    },
    member: { id: "lea", name: "Léa Moreau" },
    activity: null,
    documents: [],
    next,
  };
}

async function* published(...views: MemberTaskView[]) {
  for (const sent of views) {
    yield await Promise.resolve(sent);
  }
  await new Promise(() => undefined);
}

function pushedLater() {
  const next = Promise.withResolvers<MemberTaskView>();
  async function* pushed() {
    yield await next.promise;
    await new Promise(() => undefined);
  }
  return { views: pushed(), push: next.resolve };
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(serverQuery().queryKey, CONNECTED_TO_NORTHWIND);
  host.status.current = "connected";
  host.task.mockReset();
  host.watchTask.mockReset();
  host.documentPath.mockReset();
});

it("reads the task, then writes each view the host pushes into it", async () => {
  host.task.mockResolvedValue(view("SSO", 1));
  host.watchTask.mockResolvedValueOnce(
    published(view("SSO for the console", 2)),
  );
  host.watchTask.mockReturnValue(new Promise(() => undefined));

  const { result } = renderHook(
    () => useMemberTask(TASK_ID, { follow: true }),
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.task.title).toBe("SSO for the console");
  });
  expect(host.task).toHaveBeenCalledWith({
    taskId: TASK_ID,
    space: { orgId: NORTHWIND_ID },
  });
  expect(host.watchTask.mock.calls[0]?.[0]).toEqual({
    taskId: TASK_ID,
    after: 0,
    space: { orgId: NORTHWIND_ID },
  });
});

it("keeps the task each organisation read apart, so another one never shows it", async () => {
  host.task.mockResolvedValueOnce(view("SSO", 1));
  host.task.mockReturnValue(new Promise(() => undefined));

  const { result } = renderHook(
    () => useMemberTask(TASK_ID, { follow: false }),
    { wrapper },
  );
  await vi.waitFor(() => {
    expect(result.current.data?.task.title).toBe("SSO");
  });
  act(() => {
    queryClient.setQueryData(serverQuery().queryKey, {
      connections: [],
      shown: null,
    });
  });

  await vi.waitFor(() => {
    expect(result.current.data).toBeUndefined();
  });
  expect(host.task).toHaveBeenCalledTimes(2);
});

it("writes a task gone from the mirror as null", async () => {
  host.task.mockResolvedValue(view("SSO", 1));
  host.watchTask.mockResolvedValueOnce(published(null));
  host.watchTask.mockReturnValue(new Promise(() => undefined));

  const { result } = renderHook(
    () => useMemberTask(TASK_ID, { follow: true }),
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(result.current.data).toBeNull();
  });
});

it("reads the task again when the stream breaks, then follows it once more", async () => {
  host.task.mockResolvedValueOnce(view("SSO", 1));
  host.task.mockResolvedValue(view("SSO again", 3));
  host.watchTask.mockRejectedValueOnce(new Error("gone"));
  host.watchTask.mockReturnValue(new Promise(() => undefined));
  vi.spyOn(console, "error").mockImplementation(() => undefined);

  const { result } = renderHook(
    () => useMemberTask(TASK_ID, { follow: true }),
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.task.title).toBe("SSO again");
  });
  expect(host.watchTask).toHaveBeenCalledTimes(2);
});

it("reads the task without following it while sharing is paused", async () => {
  host.task.mockResolvedValue(view("SSO", 1));

  const { result } = renderHook(
    () => useMemberTask(TASK_ID, { follow: false }),
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.task.title).toBe("SSO");
  });
  expect(host.watchTask).not.toHaveBeenCalled();
});

it("follows nothing while the host is not connected", async () => {
  host.status.current = "reconnecting";
  host.task.mockResolvedValue(view("SSO", 1));

  const { result } = renderHook(
    () => useMemberTask(TASK_ID, { follow: true }),
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.task.title).toBe("SSO");
  });
  expect(host.watchTask).not.toHaveBeenCalled();
});

it("opens one stream for every screen that follows the task, and closes it when the last one leaves", async () => {
  host.task.mockResolvedValue(view("SSO", 1));
  host.watchTask.mockReturnValue(new Promise(() => undefined));

  const { unmount: leavePage } = renderHook(
    () => useMemberTask(TASK_ID, { follow: true }),
    {
      wrapper,
    },
  );
  const { unmount: leavePanel } = renderHook(
    () => useMemberTask(TASK_ID, { follow: true }),
    {
      wrapper,
    },
  );
  await vi.waitFor(() => {
    expect(host.watchTask).toHaveBeenCalledOnce();
  });
  const signal = host.watchTask.mock.calls[0]?.[1]?.signal;

  leavePage();
  expect(signal?.aborted).toBe(false);
  leavePanel();
  expect(signal?.aborted).toBe(true);
});

it("opens a new stream when a screen follows the task again after the last one left", async () => {
  host.task.mockResolvedValue(view("SSO", 1));
  host.watchTask.mockReturnValue(new Promise(() => undefined));

  const { unmount: leave } = renderHook(
    () => useMemberTask(TASK_ID, { follow: true }),
    {
      wrapper,
    },
  );
  await vi.waitFor(() => {
    expect(host.watchTask).toHaveBeenCalledOnce();
  });
  leave();
  renderHook(() => useMemberTask(TASK_ID, { follow: true }), { wrapper });

  await vi.waitFor(() => {
    expect(host.watchTask).toHaveBeenCalledTimes(2);
  });
});

it("asks again for the path of a shown document that had no copy yet when the host pushes the task", async () => {
  const COPY = "/Users/ada/shared-documents/org/plan.md";
  const { views, push } = pushedLater();
  host.task.mockResolvedValue(view("SSO", 1));
  host.watchTask.mockResolvedValueOnce(views);
  host.watchTask.mockReturnValue(new Promise(() => undefined));
  host.documentPath.mockResolvedValueOnce({ path: null });
  host.documentPath.mockResolvedValue({ path: COPY });

  const { result } = renderHook(
    () => {
      useMemberTask(TASK_ID, { follow: true });
      return useMemberDocumentPath({ taskId: TASK_ID, path: "plan.md" });
    },
    { wrapper },
  );
  await vi.waitFor(() => {
    expect(host.documentPath).toHaveBeenCalledOnce();
  });
  expect(result.current).toBeNull();
  push(view("SSO, plan written", 2));

  await vi.waitFor(() => {
    expect(result.current).toBe(COPY);
  });
  expect(host.documentPath).toHaveBeenLastCalledWith({
    taskId: TASK_ID,
    path: "plan.md",
  });
});

it("does not ask again for a path the host already gave", async () => {
  const { views, push } = pushedLater();
  host.task.mockResolvedValue(view("SSO", 1));
  host.watchTask.mockResolvedValueOnce(views);
  host.watchTask.mockReturnValue(new Promise(() => undefined));
  host.documentPath.mockResolvedValue({ path: "/copy/plan.md" });

  const { result } = renderHook(
    () => ({
      task: useMemberTask(TASK_ID, { follow: true }),
      path: useMemberDocumentPath({ taskId: TASK_ID, path: "plan.md" }),
    }),
    { wrapper },
  );
  await vi.waitFor(() => {
    expect(result.current.path).toBe("/copy/plan.md");
  });
  push(view("SSO, plan written", 2));

  await vi.waitFor(() => {
    expect(result.current.task.data?.task.title).toBe("SSO, plan written");
  });
  expect(host.documentPath).toHaveBeenCalledOnce();
});

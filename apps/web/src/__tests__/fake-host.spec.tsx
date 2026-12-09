import type { OpenCommentCounts } from "@repo/sdk";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { fakeHost, fakeHostClient } from "~/__tests__/fake-host";
import { settleWithoutAct } from "~/__tests__/settle-without-act";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

function wrapperOf(queryClient: QueryClient) {
  return function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

function freshQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

it("calls an overridden procedure with its input and hands its answer to the query", async () => {
  const countOpen = vi.fn<(input: unknown) => Promise<OpenCommentCounts>>();
  countOpen.mockResolvedValue({ counts: [{ path: "plan.md", open: 2 }] });
  const { orpc } = fakeHost({ comment: { countOpen } });

  const { result } = renderHook(
    () =>
      useQuery(
        orpc.comment.countOpen.queryOptions({ input: { taskId: TASK_ID } }),
      ),
    { wrapper: wrapperOf(freshQueryClient()) },
  );

  await vi.waitFor(() => {
    expect(result.current.data).toEqual({
      counts: [{ path: "plan.md", open: 2 }],
    });
  });
  expect(countOpen).toHaveBeenCalledWith({ taskId: TASK_ID });
});

it("keeps a query of a procedure nobody overrode pending, without an error", async () => {
  const { orpc } = fakeHost();

  const { result } = renderHook(() => useQuery(orpc.task.list.queryOptions()), {
    wrapper: wrapperOf(freshQueryClient()),
  });
  await settleWithoutAct();

  expect(result.current.status).toBe("pending");
  expect(result.current.error).toBeNull();
});

it("invalidates a key no query of the spec reads, and leaves the others alone", async () => {
  const queryClient = freshQueryClient();
  const { orpc } = fakeHost({
    comment: { countOpen: () => Promise.resolve({ counts: [] }) },
  });
  const { result } = renderHook(
    () =>
      useQuery(
        orpc.comment.countOpen.queryOptions({ input: { taskId: TASK_ID } }),
      ),
    { wrapper: wrapperOf(queryClient) },
  );
  await vi.waitFor(() => {
    expect(result.current.data).toEqual({ counts: [] });
  });

  await queryClient.invalidateQueries({ queryKey: orpc.task.key() });

  expect(result.current.data).toEqual({ counts: [] });
});

it("cancels a query of a procedure nobody overrode", async () => {
  const queryClient = freshQueryClient();
  const { orpc } = fakeHost();
  renderHook(() => useQuery(orpc.task.list.queryOptions()), {
    wrapper: wrapperOf(queryClient),
  });

  await queryClient.cancelQueries({ queryKey: orpc.task.list.key() });

  expect(
    queryClient.getQueryState(orpc.task.list.queryKey())?.fetchStatus,
  ).toBe("idle");
});

it("passes a refusal of an overridden procedure on to the caller", async () => {
  const client = fakeHostClient({
    sync: { announcement: () => Promise.reject(new Error("refused")) },
  });

  await expect(client.sync.announcement()).rejects.toThrow("refused");
});

it("lets a spec replace the other exports of the host module", () => {
  const host = fakeHost({}, { hostPlatform: "linux" });

  expect(host.hostPlatform).toBe("linux");
  expect(host.hostConnectionStatus()).toBe("connected");
});

function counts() {
  return Promise.resolve({ counts: [] });
}

it("refuses, at typecheck, a procedure the contract does not have or a wrong answer", () => {
  // @ts-expect-error -- no procedure of the comment router is named countOpened
  const renamed = fakeHost({ comment: { countOpened: counts } });
  // @ts-expect-error -- server.get answers the connections, not counts
  const wrongAnswer = fakeHost({ server: { get: counts } });

  expect([renamed.hostAvailable, wrongAnswer.hostAvailable]).toEqual([
    true,
    true,
  ]);
});

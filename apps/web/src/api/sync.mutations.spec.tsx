import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useDisconnect } from "~/api/sync.mutations";
import {
  preferencesQuery,
  serverQuery,
  taskListQuery,
} from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  disconnect: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => Promise.resolve(null) },
    task: {
      list: () =>
        Promise.resolve({
          tasks: [],
          flowConversations: [],
          toolConversations: [],
          automationRuns: [],
        }),
    },
    preference: { get: () => Promise.resolve(null) },
    sync: {
      disconnect: () => host.disconnect(),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

let queryClient: QueryClient;

beforeEach(() => {
  host.disconnect.mockReset();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: [],
    shown: null,
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  queryClient.setQueryData(preferencesQuery().queryKey, null as never);
});

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function stale(): boolean[] {
  return [
    serverQuery().queryKey,
    taskListQuery().queryKey,
    preferencesQuery().queryKey,
  ].map(
    (queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated ?? false,
  );
}

it.each([
  ["answers", () => Promise.resolve(null)],
  ["fails", () => Promise.reject(new Error("refused"))],
])(
  "reads the connections, my tasks and the space shown again once the host %s",
  async (_name, answer) => {
    host.disconnect.mockImplementation(answer);
    const { result } = renderHook(() => useDisconnect(), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync("0193f5a0-7c1e-7a00-8000-000000000001")
        .catch(() => undefined);
    });

    expect(host.disconnect).toHaveBeenCalledOnce();
    expect(stale()).toEqual([true, true, true]);
  },
);

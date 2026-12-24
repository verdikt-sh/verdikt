import type { FlowDetail, FlowSummary, NewFlow } from "@repo/sdk";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  useFlow,
  useFlowCatalogFeed,
  usePreloadedFlows,
} from "~/api/flow.queries";
import { flowQuery, newFlowQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail>>(),
  newFlow: vi.fn<(input: { id: string }) => Promise<NewFlow | null>>(),
  watchCatalog: vi.fn<() => Promise<AsyncGenerator<Record<string, never>>>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: {
      get: host.get,
      newFlow: host.newFlow,
      watchCatalog: () => host.watchCatalog() as never,
    },
  });
});

let queryClient: QueryClient;

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});

afterEach(() => {
  queryClient.clear();
  host.get.mockReset();
});

function wrapper({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function flowsOf(...ids: string[]): FlowSummary[] {
  return ids.map((id) => ({
    id,
    token: `/${id}`,
    name: id,
    description: null,
    level: "project",
    repoPath: "/code/platform",
    stepCount: 1,
    launchable: true,
    problem: null,
    local: null,
    deletedLocally: false,
  }));
}

function asked(): string[] {
  return host.get.mock.calls.map(([{ id }]) => id);
}

describe("usePreloadedFlows", () => {
  it("reads the listed flows one after the other, so a picked one shows at once", async () => {
    const first = Promise.withResolvers<FlowDetail>();
    host.get.mockImplementation(({ id }) =>
      id === "ship" ? first.promise : Promise.resolve({ id } as FlowDetail),
    );
    const listed = flowsOf("ship", "review");
    renderHook(
      () => {
        usePreloadedFlows(listed);
      },
      { wrapper },
    );

    await vi.waitFor(() => {
      expect(asked()).toEqual(["ship"]);
    });
    first.resolve({ id: "ship" } as FlowDetail);
    await vi.waitFor(() => {
      expect(asked()).toEqual(["ship", "review"]);
    });

    const { result } = renderHook(() => useFlow("ship"), { wrapper });
    expect(result.current).toEqual({
      flow: { id: "ship" },
      loading: false,
      failed: false,
    });
  });

  it("goes on past a flow it cannot read, and stops once the list is gone", async () => {
    const second = Promise.withResolvers<FlowDetail>();
    host.get.mockImplementation(({ id }) =>
      id === "ship" ? Promise.reject(new Error("gone")) : second.promise,
    );
    const listed = flowsOf("ship", "review", "release");
    const { unmount } = renderHook(
      () => {
        usePreloadedFlows(listed);
      },
      { wrapper },
    );
    await vi.waitFor(() => {
      expect(asked()).toEqual(["ship", "review"]);
    });

    unmount();
    second.resolve({ id: "review" } as FlowDetail);
    await second.promise;
    await Promise.resolve();

    expect(asked()).toEqual(["ship", "review"]);
  });
});

describe("useFlowCatalogFeed", () => {
  it("lists the files of a new flow on the page left open while they are written", async () => {
    const change = Promise.withResolvers<Record<string, never>>();
    host.watchCatalog.mockResolvedValue(
      (async function* changes() {
        yield await change.promise;
        await new Promise(() => undefined);
      })(),
    );
    const empty = {
      id: "ship",
      name: "ship",
      path: ".verdikt/flows/ship.yaml",
      request: null,
      taskId: null,
      sessionId: null,
      files: [],
    } satisfies NewFlow;
    const written: NewFlow = {
      ...empty,
      files: [{ path: empty.path, change: "new", digest: "d1" }],
    };
    host.newFlow.mockResolvedValueOnce(empty);
    host.newFlow.mockResolvedValue(written);
    const { result } = renderHook(
      () => {
        useFlowCatalogFeed();
        return useQuery(newFlowQuery("ship")).data;
      },
      { wrapper },
    );
    await vi.waitFor(() => {
      expect(result.current).toEqual(empty);
    });

    change.resolve({});

    await vi.waitFor(() => {
      expect(result.current).toEqual(written);
    });
  });

  it("reads a flow again when the catalog changed while it was still being read ahead", async () => {
    const change = Promise.withResolvers<Record<string, never>>();
    host.watchCatalog.mockResolvedValue(
      (async function* changes() {
        yield await change.promise;
        await new Promise(() => undefined);
      })(),
    );
    const before = Promise.withResolvers<FlowDetail>();
    host.get.mockReturnValueOnce(before.promise);
    host.get.mockResolvedValue({ id: "ship", name: "after" } as FlowDetail);
    const listed = flowsOf("ship");
    renderHook(
      () => {
        useFlowCatalogFeed();
        usePreloadedFlows(listed);
      },
      { wrapper },
    );
    await vi.waitFor(() => {
      expect(asked()).toEqual(["ship"]);
    });

    change.resolve({});
    await vi.waitFor(() => {
      expect(
        queryClient.getQueryState(flowQuery("ship").queryKey)?.fetchStatus,
      ).toBe("idle");
    });
    before.resolve({ id: "ship", name: "before" } as FlowDetail);
    await before.promise;

    const { result } = renderHook(() => useFlow("ship"), { wrapper });
    await vi.waitFor(() => {
      expect(result.current.flow?.name).toBe("after");
    });
  });
});

import type { FlowDetail, FlowSummary } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useFlow, usePreloadedFlows } from "~/api/flow.queries";

const host = vi.hoisted(() => ({
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ flow: { get: host.get } });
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

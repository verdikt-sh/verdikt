import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useMembers } from "~/api/server.queries";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import {
  useServerCheck,
  useSessionEndedNotice,
} from "~/hooks/use-server-check";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const CONNECTION = {
  orgId: NORTHWIND,
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "reachable",
};

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  check: vi.fn<() => Promise<null>>(),
  listMembers: vi.fn<() => Promise<unknown>>(),
  notify: vi.fn(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: {
      get: () => host.get(),
      check: () => host.check(),
      listDevices: () => Promise.resolve({ devices: [] }),
      listMembers: () => host.listMembers(),
    },
    sync: { mode: () => Promise.resolve({ mode: "organisation" }) },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: NORTHWIND }),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

beforeEach(() => {
  host.get.mockReset();
  host.get.mockImplementation(() =>
    Promise.resolve({ connections: [{ ...CONNECTION }], shown: NORTHWIND }),
  );
  host.check.mockReset();
  host.listMembers.mockReset();
  host.listMembers.mockResolvedValue({ members: [] });
  host.notify.mockReset();
});

function useShownServerCheck(showsChecking: boolean) {
  return useServerCheck(useCurrentConnection().connection, showsChecking);
}

function renderTwoChecks() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(
    () => [useShownServerCheck(true), useShownServerCheck(true)] as const,
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
}

async function connected(
  result: ReturnType<typeof renderTwoChecks>["result"],
): Promise<void> {
  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(result.current[0].checking).toBe(false);
}

it("says every caller is checking while any one of them checks", async () => {
  const answer = Promise.withResolvers<null>();
  host.check.mockReturnValue(answer.promise);
  const { result } = renderTwoChecks();
  await connected(result);

  act(() => {
    result.current[0].check();
  });

  await waitFor(() => {
    expect(result.current[1].checking).toBe(true);
  });
  act(() => {
    answer.resolve(null);
  });
  await waitFor(() => {
    expect(result.current[1].checking).toBe(false);
  });
});

it("does not render a caller that hides the check while another one checks", async () => {
  const answer = Promise.withResolvers<null>();
  host.check.mockReturnValue(answer.promise);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const renders = { hidden: 0 };
  const { result: checker } = renderHook(() => useShownServerCheck(true), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  const { result: hidden } = renderHook(
    () => {
      renders.hidden += 1;
      return useShownServerCheck(false);
    },
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  const before = renders.hidden;

  act(() => {
    checker.current.check();
  });
  await waitFor(() => {
    expect(checker.current.checking).toBe(true);
  });
  act(() => {
    answer.resolve(null);
  });
  await waitFor(() => {
    expect(checker.current.checking).toBe(false);
  });

  expect(hidden.current.checking).toBe(false);
  expect(renders.hidden).toBe(before);
});

it("runs one check, and says once that the session ended, when two callers ask at the same time", async () => {
  host.check.mockRejectedValue(new ORPCError("SERVER.SESSION_ENDED"));
  const { result } = renderTwoChecks();
  await connected(result);

  act(() => {
    result.current[0].check();
    result.current[1].check();
  });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith(
      "SERVER.SESSION_ENDED",
      { organisation: "Northwind" },
    );
  });
  expect(host.check).toHaveBeenCalledOnce();
});

it("says once that the session ended when a call fails so, even after the app went back to solo", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { rerender } = renderHook(
    ({ error }: { error: unknown }) => {
      useSessionEndedNotice(useCurrentConnection().connection, error);
    },
    {
      initialProps: { error: null as unknown },
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  host.get.mockResolvedValue({ connections: [] });
  await act(() => queryClient.invalidateQueries());

  const ended = new ORPCError("SERVER.SESSION_ENDED");
  rerender({ error: ended });
  rerender({ error: ended });

  expect(host.notify).toHaveBeenCalledExactlyOnceWith("SERVER.SESSION_ENDED", {
    organisation: "Northwind",
  });
});

it("says nothing for a failure other than an ended session", async () => {
  host.check.mockRejectedValue(new ORPCError("SERVER.UNREACHABLE"));
  const { result } = renderTwoChecks();
  await connected(result);

  act(() => {
    result.current[0].check();
  });

  await waitFor(() => {
    expect(host.check).toHaveBeenCalledOnce();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(host.notify).not.toHaveBeenCalled();
});

it("reads the members again after a check", async () => {
  host.check.mockResolvedValue(null);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result } = renderHook(
    () => ({
      check: useShownServerCheck(true),
      members: useMembers(NORTHWIND, true),
    }),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  await waitFor(() => {
    expect(result.current.members.isSuccess).toBe(true);
  });
  const lists = host.listMembers.mock.calls.length;

  act(() => {
    result.current.check.check();
  });

  await waitFor(() => {
    expect(host.listMembers.mock.calls.length).toBeGreaterThan(lists);
  });
});

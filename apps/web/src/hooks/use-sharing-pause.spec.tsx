import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { SHOWING_NORTHWIND, serverWith } from "~/__tests__/server-state";
import { useSharingPause } from "~/hooks/use-sharing-pause";

const CONNECTION = {
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
};

const host = vi.hoisted(() => ({ get: vi.fn<() => Promise<unknown>>() }));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => host.get() },
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

beforeEach(() => {
  host.get.mockReset();
});

function renderPause() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(() => useSharingPause(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

it("is not paused while the host has not said whether it is connected", () => {
  host.get.mockReturnValue(new Promise(() => undefined));

  const { result } = renderPause();

  expect(result.current).toBeNull();
});

it("is not paused while the app is solo", async () => {
  host.get.mockResolvedValue(serverWith(null));

  const { result } = renderPause();

  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });
  expect(result.current).toBeNull();
});

it("is not paused while the versions go together", async () => {
  host.get.mockResolvedValue(serverWith(CONNECTION));

  const { result } = renderPause();

  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });
  expect(result.current).toBeNull();
});

it("pauses sharing with the organisation while the versions do not go together", async () => {
  host.get.mockResolvedValue(
    serverWith({
      ...CONNECTION,
      incompatibility: {
        outdated: "server",
        version: "0.2.3",
        neededVersion: "0.3.0",
      },
    }),
  );

  const { result } = renderPause();

  await waitFor(() => {
    expect(result.current).toEqual({
      outdated: "server",
      version: "0.2.3",
      neededVersion: "0.3.0",
      organisation: "Northwind",
    });
  });
});

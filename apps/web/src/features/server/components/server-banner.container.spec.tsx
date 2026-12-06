import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { SHOWING_NORTHWIND, serverWith } from "~/__tests__/server-state";
import { ServerBannerContainer } from "~/features/server/server-banner.container";

const CONNECTION = {
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "unreachable",
};

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  check: vi.fn<() => Promise<null>>(),
  status: vi.fn<() => string>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
    server: {
      get: () => host.get(),
      check: () => host.check(),
      listDevices: () => Promise.resolve({ devices: [] }),
      listMembers: () => Promise.resolve({ members: [] }),
    },
    sync: { mode: () => Promise.resolve({ mode: "organisation" }) },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => host.status(),
    onHostConnectionChange: () => () => undefined,
  };
});

beforeEach(() => {
  host.get.mockReset();
  host.get.mockResolvedValue(serverWith(CONNECTION));
  host.check.mockReset();
  host.check.mockResolvedValue(null);
  host.status.mockReset();
  host.status.mockReturnValue("connected");
});

function renderBanner() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ServerBannerContainer />
    </QueryClientProvider>,
  );
}

it("says the server cannot be reached, and retries on Retry", async () => {
  renderBanner();

  expect(await screen.findByRole("status")).toHaveTextContent(
    "Can't reach verdikt.northwind.dev.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  await waitFor(() => {
    expect(host.check).toHaveBeenCalledOnce();
  });
});

it("says nothing while the server answers", async () => {
  host.get.mockResolvedValue(serverWith({ ...CONNECTION, link: "reachable" }));
  renderBanner();
  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("says nothing while the app is solo", async () => {
  host.get.mockResolvedValue(serverWith(null));
  renderBanner();
  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("leaves the banner to the host's own while the page is not connected to it", async () => {
  host.status.mockReturnValue("reconnecting");
  renderBanner();
  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

import type { SyncStatus } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { SidebarFooterContainer } from "~/features/sidebar/sidebar-footer.container";
import { serverQuery, syncStatusQuery } from "~/lib/host-queries";
import { notify, notifyWithAction } from "~/lib/notify";

const CONNECTION = {
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
} as const;

const host = vi.hoisted(() => ({
  run: vi.fn<() => Promise<unknown>>(),
  reveal: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => new Promise(() => undefined) },
    sync: { status: () => new Promise(() => undefined) },
    export: {
      run: () => host.run(),
      reveal: (input: unknown) => host.reveal(input),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

vi.mock("~/lib/notify", () => ({ notify: vi.fn(), notifyWithAction: vi.fn() }));

beforeEach(() => {
  host.run.mockReset();
  host.reveal.mockReset();
  vi.mocked(notify).mockReset();
  vi.mocked(notifyWithAction).mockReset();
});

type Seed = {
  connection?: typeof CONNECTION | null;
  status?: SyncStatus;
};

async function mount({ connection, status }: Seed) {
  const queryClient = new QueryClient();
  if (connection !== undefined) {
    queryClient.setQueryData(serverQuery().queryKey, { connection });
  }
  if (status !== undefined) {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      status,
      pulled: 0,
      next: 1,
    });
  }
  const router = createRouter({
    routeTree: createRootRoute({ component: SidebarFooterContainer }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  await act(() => router.load());
  return { queryClient, view };
}

function shownStatus(): string | null {
  return (
    screen.queryByTitle("Connected to verdikt.northwind.dev")?.textContent ??
    null
  );
}

afterEach(() => {
  vi.useRealTimers();
});

it("shows nothing until it knows the server", async () => {
  const { view } = await mount({ status: { state: "solo" } });

  expect(view.container).toBeEmptyDOMElement();
});

it("says the only copy is local without a server", async () => {
  await mount({ connection: null, status: { state: "solo" } });

  expect(screen.getByText("Only copy is local")).toBeInTheDocument();
});

it("shows the organisation with no status until the status is read", async () => {
  await mount({ connection: CONNECTION });

  expect(screen.getByText("Northwind")).toBeInTheDocument();
  expect(shownStatus()).toBeNull();
});

it("shows no status while the host still says solo", async () => {
  await mount({ connection: CONNECTION, status: { state: "solo" } });

  expect(screen.getByText("Northwind")).toBeInTheDocument();
  expect(shownStatus()).toBeNull();
});

it.each([
  [{ state: "synced" } as const, "Synced"],
  [{ state: "paused", waiting: 3 } as const, "Sync paused"],
  [
    {
      state: "uploading",
      tasks: { sent: 25, total: 65 },
      documents: { sent: 90, total: 236 },
      percent: 38,
    } as const,
    "Uploading 38%",
  ],
])("shows the organisation with the status %o", async (status, label) => {
  await mount({ connection: CONNECTION, status });

  expect(screen.getByText("Northwind")).toBeInTheDocument();
  expect(shownStatus()).toBe(label);
});

it("says Syncing, never Synced, while the server is unreachable within the grace, then Offline", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { queryClient } = await mount({
    connection: CONNECTION,
    status: { state: "synced" },
  });

  act(() => {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      status: { state: "offline", waiting: 0, lastSyncedAt: null },
      pulled: 0,
      next: 2,
    });
  });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(shownStatus()).toBe("Syncing");

  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(shownStatus()).toBe("Offline");
});

it("keeps Syncing shown for 400 ms before Synced", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { queryClient } = await mount({
    connection: CONNECTION,
    status: { state: "synced" },
  });

  const seen = (state: SyncStatus, next: number) => {
    act(() => {
      queryClient.setQueryData(syncStatusQuery().queryKey, {
        status: state,
        pulled: 0,
        next,
      });
    });
  };
  seen({ state: "syncing" }, 2);
  await waitFor(() => {
    expect(shownStatus()).toBe("Syncing");
  });
  seen({ state: "synced" }, 3);
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(shownStatus()).toBe("Syncing");

  act(() => {
    vi.advanceTimersByTime(400);
  });
  expect(shownStatus()).toBe("Synced");
});

it("exports a copy from the footer without a server, then shows it in Finder from the toast", async () => {
  const name = "verdikt-export-2026-11-13.zip";
  host.run.mockResolvedValue({ name, shownPath: `~/Downloads/${name}` });
  host.reveal.mockResolvedValue(null);
  await mount({ connection: null, status: { state: "solo" } });

  fireEvent.click(screen.getByRole("button", { name: "Export" }));

  await waitFor(() => {
    expect(notifyWithAction).toHaveBeenCalledWith("EXPORT.DONE", {
      values: { file: `~/Downloads/${name}` },
      onAction: expect.any(Function),
    });
  });
  vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();
  await waitFor(() => {
    expect(host.reveal).toHaveBeenCalledWith({ name });
  });
});

it("says an export that is no longer in Downloads by its code", async () => {
  const name = "verdikt-export-2026-11-13.zip";
  const { ORPCError } = await import("@orpc/client");
  host.run.mockResolvedValue({ name, shownPath: `~/Downloads/${name}` });
  host.reveal.mockRejectedValue(
    new ORPCError("EXPORT.NOT_FOUND", { status: 404 }),
  );
  await mount({ connection: null, status: { state: "solo" } });

  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  await waitFor(() => {
    expect(notifyWithAction).toHaveBeenCalledOnce();
  });
  vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();

  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("EXPORT.NOT_FOUND");
  });
});

it("offers no export once connected", async () => {
  await mount({ connection: CONNECTION, status: { state: "synced" } });

  expect(
    screen.queryByRole("button", { name: "Export" }),
  ).not.toBeInTheDocument();
});

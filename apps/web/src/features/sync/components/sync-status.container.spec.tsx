import type { SyncStatusSnapshot } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID, SHOWING_NORTHWIND } from "~/__tests__/server-state";
import { SyncStatusContainer } from "~/features/sync/sync-status.container";
import {
  preferencesQuery,
  serverQuery,
  syncStatusQuery,
} from "~/lib/host-queries";

const CONNECTION = {
  orgId: NORTHWIND_ID,
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
};

const UPLOADING = {
  state: "uploading",
  tasks: { sent: 25, total: 65 },
  documents: { sent: 90, total: 236 },
  percent: 38,
} as const;

const host = vi.hoisted(() => ({
  connection: null as unknown,
  changes: [] as unknown[],
  notify: vi.fn(),
  wake: vi.fn(() => Promise.resolve(null)),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: {
      get: () =>
        Promise.resolve({
          connections: host.connection === null ? [] : [host.connection],
          shown: host.connection === null ? null : NORTHWIND_ID,
        }),
    },
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
    sync: {
      status: () => Promise.resolve({ status: { state: "solo" }, next: 0 }),
      watchStatus: async (
        _input: unknown,
        options: { signal?: AbortSignal },
      ) => {
        async function* changes() {
          for (const change of host.changes) {
            yield await Promise.resolve(change);
          }
          await new Promise((resolve) => {
            options.signal?.addEventListener("abort", resolve);
          });
        }
        return Promise.resolve(changes());
      },
      wake: () => host.wake(),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

function snapshot(status: unknown, next: number): SyncStatusSnapshot {
  return { status, next, pulled: 0 } as SyncStatusSnapshot;
}

function mount() {
  const queryClient = new QueryClient();
  if (host.connection !== null) {
    queryClient.setQueryData(serverQuery().queryKey, {
      connections: [host.connection],
      shown: NORTHWIND_ID,
    } as never);
    queryClient.setQueryData(preferencesQuery().queryKey, SHOWING_NORTHWIND);
  }
  const view = render(
    <QueryClientProvider client={queryClient}>
      <SyncStatusContainer />
    </QueryClientProvider>,
  );
  return { queryClient, view };
}

beforeEach(() => {
  host.connection = CONNECTION;
  host.changes = [];
  host.notify.mockReset();
  host.wake.mockClear();
});

it("renders nothing of its own", () => {
  const { view } = mount();

  expect(view.container).toBeEmptyDOMElement();
});

it("says everything is on the server once the upload it saw is over", async () => {
  host.changes = [snapshot(UPLOADING, 1), snapshot({ state: "synced" }, 2)];

  mount();

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SYNC.UPLOADED", {
      tasks: "65 tasks",
      documents: "236 documents",
      organisation: "Northwind",
    });
  });
});

it("says nothing once an upload that had nothing to send is over", async () => {
  host.changes = [
    snapshot(
      {
        state: "uploading",
        tasks: { sent: 0, total: 0 },
        documents: { sent: 0, total: 0 },
        percent: 0,
      },
      1,
    ),
    snapshot({ state: "synced" }, 2),
  ];

  const { queryClient } = mount();

  await waitFor(() => {
    expect(queryClient.getQueryData(syncStatusQuery().queryKey)).toEqual(
      snapshot({ state: "synced" }, 2),
    );
  });
  expect(host.notify).not.toHaveBeenCalled();
});

it("says nothing for an upload whose organisation the page does not know", async () => {
  host.connection = null;
  host.changes = [snapshot(UPLOADING, 1), snapshot({ state: "synced" }, 2)];

  const { queryClient } = mount();

  await waitFor(() => {
    expect(queryClient.getQueryData(syncStatusQuery().queryKey)).toEqual(
      snapshot({ state: "synced" }, 2),
    );
  });
  expect(host.notify).not.toHaveBeenCalled();
});

it("asks the host to wake its sync once per return of the network, and stops when it leaves", async () => {
  const { view } = mount();

  window.dispatchEvent(new Event("online"));
  await waitFor(() => {
    expect(host.wake).toHaveBeenCalledOnce();
  });
  view.unmount();
  window.dispatchEvent(new Event("online"));

  expect(host.wake).toHaveBeenCalledOnce();
});

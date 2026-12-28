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

type ServerCopy = "read" | "unread" | "stale";

const ANOTHER_ORG_ID = "0190a3c2-7b1e-7c00-8000-00000000a0a0";

const UPLOADING = {
  state: "uploading",
  again: false,
  tasks: { sent: 25, total: 65 },
  documents: { sent: 90, total: 236 },
  percent: 38,
} as const;

const host = vi.hoisted(() => ({
  async *streamOf(items: unknown[], signal?: AbortSignal) {
    for (const item of items) {
      yield await Promise.resolve(item);
    }
    await new Promise((resolve) => {
      signal?.addEventListener("abort", resolve);
    });
  },
  connection: null as unknown,
  changes: [] as unknown[],
  notices: [] as unknown[],
  notify: vi.fn(),
  notifyReportable: vi.fn(),
  wake: vi.fn(() => Promise.resolve(null)),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    server: {
      get: () =>
        Promise.resolve({
          connections: host.connection === null ? [] : [host.connection],
          shown: host.connection === null ? null : NORTHWIND_ID,
        } as never),
    },
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
    sync: {
      status: () =>
        Promise.resolve({
          orgId: null,
          status: { state: "solo" },
          unsent: { count: 0, waiting: 0, version: 0, trouble: false },
          unsentElsewhere: [],
          live: true,
          restored: null,
          next: 0,
          pulled: 0,
        }),
      watchStatus: ((_input: unknown, options: { signal?: AbortSignal }) =>
        Promise.resolve(host.streamOf(host.changes, options.signal))) as never,
      watchRefusalNotices: ((
        _input: unknown,
        options: { signal?: AbortSignal },
      ) =>
        Promise.resolve(host.streamOf(host.notices, options.signal))) as never,
      wake: () => host.wake(),
    },
  });
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyFailure: failureNoticeOn(host.notify),
    notifyReportable: host.notifyReportable,
  };
});

function snapshot(status: unknown, next: number): SyncStatusSnapshot {
  return {
    orgId: null,
    status,
    unsent: { count: 0, waiting: 0, version: 0, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored: null,
    next,
    pulled: 0,
  } as SyncStatusSnapshot;
}

function mount({ server = "read" }: { server?: ServerCopy } = {}) {
  const queryClient = new QueryClient();
  if (server === "stale") {
    queryClient.setQueryData(serverQuery().queryKey, {
      connections: [],
      shown: null,
    });
  }
  if (host.connection !== null && server === "read") {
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
  host.notices = [];
  host.notify.mockReset();
  host.notifyReportable.mockReset();
  host.wake.mockClear();
});

it("renders nothing of its own", () => {
  const { view } = mount();

  expect(view.container).toBeEmptyDOMElement();
});

it("tells once that the server was restored, and not that everything was uploaded", async () => {
  const restored = { orgId: NORTHWIND_ID, at: new Date().toISOString() };
  const old = { orgId: NORTHWIND_ID, at: "2026-01-01T00:00:00.000Z" };
  host.changes = [
    { ...snapshot({ state: "synced" }, 1), restored: old },
    snapshot({ ...UPLOADING, again: true }, 2),
    { ...snapshot({ state: "synced" }, 3), restored },
    { ...snapshot({ state: "synced" }, 4), restored },
  ];

  mount();

  await waitFor(() => {
    expect(host.changes).toHaveLength(4);
    expect(host.notify).toHaveBeenCalled();
  });
  expect(host.notify.mock.calls).toEqual([
    ["SYNC.RESTORED", { organisation: "Northwind" }],
  ]);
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
        again: false,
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

it("names the one task the server refused as another member's", async () => {
  host.notices = [
    { orgId: NORTHWIND_ID, title: "Fix login redirect", refusals: 2 },
  ];

  mount();

  await waitFor(() => {
    expect(host.notifyReportable).toHaveBeenCalledExactlyOnceWith(
      "SYNC.REFUSED_ONE",
      {
        organisation: "Northwind",
        server: "verdikt.northwind.dev",
        title: "Fix login redirect",
      },
    );
  });
});

it("counts the changes the server refused when they span several tasks", async () => {
  host.notices = [{ orgId: NORTHWIND_ID, title: null, refusals: 3 }];

  mount();

  await waitFor(() => {
    expect(host.notifyReportable).toHaveBeenCalledExactlyOnceWith(
      "SYNC.REFUSED_MANY",
      {
        organisation: "Northwind",
        server: "verdikt.northwind.dev",
        changes: "3 changes",
      },
    );
  });
});

it.each([
  ["before the page read the server", "unread"],
  [
    "when the page's copy of the server does not list its organisation yet",
    "stale",
  ],
] as const)("names a refused task %s", async (_when, server) => {
  host.notices = [
    { orgId: NORTHWIND_ID, title: "Fix login redirect", refusals: 1 },
  ];

  mount({ server });

  await waitFor(() => {
    expect(host.notifyReportable).toHaveBeenCalledExactlyOnceWith(
      "SYNC.REFUSED_ONE",
      {
        organisation: "Northwind",
        server: "verdikt.northwind.dev",
        title: "Fix login redirect",
      },
    );
  });
});

it("says nothing of a refusal notice from an organisation the server does not list", async () => {
  host.notices = [
    { orgId: ANOTHER_ORG_ID, title: "Ship the export", refusals: 1 },
    { orgId: NORTHWIND_ID, title: "Fix login redirect", refusals: 1 },
  ];

  mount();

  await waitFor(() => {
    expect(host.notifyReportable).toHaveBeenCalledExactlyOnceWith(
      "SYNC.REFUSED_ONE",
      {
        organisation: "Northwind",
        server: "verdikt.northwind.dev",
        title: "Fix login redirect",
      },
    );
  });
});

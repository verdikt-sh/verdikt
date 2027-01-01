import type {
  InsightsStorageStatus,
  MoveStatuses,
  ServerConnection,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { seedCurrentConnection } from "~/__tests__/current-connection";
import { resetStores } from "~/__tests__/resettable-stores";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { StorageBannerContainer } from "~/features/storage-alert/storage-banner.container";
import { StorageStatusContainer } from "~/features/storage-alert/storage-status.container";
import { orpc } from "~/lib/host";

const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";

const host = vi.hoisted(() => {
  const sends: ((change: unknown) => void)[] = [];
  return {
    sends,
    onlyOnServer: vi.fn<() => Promise<MoveStatuses>>(),
    bringBack: vi.fn<(input: unknown) => Promise<{ missing: string[] }>>(),
    async *statuses() {
      for (;;) {
        yield await new Promise((resolve) => {
          sends.push(resolve);
        });
      }
    },
  };
});

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    deviceStorage: {
      onlyOnServer: host.onlyOnServer,
      bringBack: host.bringBack as never,
    },
    insights: {
      watchStorageStatus: (() => Promise.resolve(host.statuses())) as never,
    },
  });
});

const NORTHWIND: ServerConnection = {
  orgId: NORTHWIND_ID,
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: "Alex Martin" },
  link: "reachable",
  incompatibility: null,
  copiesConversations: true,
  deletesConversations: true,
  membersReadInsights: true,
};

const STORAGE = {
  total: 0,
  disk: null,
  perMonth: null,
  curve: [],
  kinds: [],
  fixedKinds: [],
  limit: null,
  heldUntil: null,
};

function status(
  changes: Partial<InsightsStorageStatus> = {},
): InsightsStorageStatus {
  return {
    orgId: NORTHWIND_ID,
    storageNumber: null,
    runningOut: true,
    since: "2026-12-01T10:00:00.000Z",
    detail: null,
    pending: [],
    ...changes,
  };
}

async function send(...organisations: InsightsStorageStatus[]): Promise<void> {
  await vi.waitFor(() => {
    expect(host.sends).toHaveLength(1);
  });
  await act(async () => {
    host.sends.shift()?.({ organisations, next: 1 });
    await Promise.resolve();
  });
  await vi.waitFor(() => {
    expect(host.sends).toHaveLength(1);
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

function open(connection: ServerConnection | null = NORTHWIND, at = "/") {
  const queryClient = new QueryClient();
  seedCurrentConnection(queryClient, connection);
  const root = createRootRoute({
    component: () => (
      <>
        <StorageStatusContainer />
        <StorageBannerContainer />
      </>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/insights" }),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  );
  return queryClient;
}

beforeEach(() => {
  localStorage.clear();
  host.sends.length = 0;
  host.onlyOnServer.mockReset();
  host.onlyOnServer.mockResolvedValue({ moves: [] });
  host.bringBack.mockReset();
  host.bringBack.mockResolvedValue({ missing: [] });
  resetStores();
});

it.each(["owner", "admin", "member"] as const)(
  "tells %s that the shown organisation runs out of storage",
  async (role) => {
    open({ ...NORTHWIND, account: { ...NORTHWIND.account, role } });
    await send(status());

    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent("Northwind is running out of storage.");
    expect(banner).toHaveTextContent(
      "Ask an admin of Northwind to sort it out.",
    );
  },
);

const ALERT: NonNullable<InsightsStorageStatus["detail"]>[number] = {
  subject: "conversations",
  bytes: 34_000_000_000,
  limit: 40_000_000_000,
  percent: 85,
  perMonth: 13_600_000_000,
  fullInDays: 13,
  since: "2026-12-01T10:00:00.000Z",
  whenFull: "delete",
};

it("leaves Insights to the detailed banner of an owner or an admin", async () => {
  open(NORTHWIND, "/insights?tab=storage");
  await send(status());
  await screen.findByRole("status");

  await send(status({ detail: [ALERT] }));

  await vi.waitFor(() => {
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

it.each([
  ["elsewhere than in Insights", "/", NORTHWIND, [ALERT]],
  ["on the costs of Insights", "/insights", NORTHWIND, [ALERT]],
  ["in Insights without the detail", "/insights?tab=overview", NORTHWIND, null],
  [
    "in Insights while sharing is paused",
    "/insights?tab=overview",
    {
      ...NORTHWIND,
      incompatibility: {
        outdated: "app" as const,
        version: "0.7.0",
        neededVersion: "0.8.0",
      },
    },
    [ALERT],
  ],
])("stays %s", async (_where, at, connection, detail) => {
  open(connection, at);
  await send(status({ detail }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "Northwind is running out of storage.",
  );
});

function storageOf(orgId: string) {
  return orpc.insights.storage.queryKey({ input: { orgId, period: "30d" } });
}

it("goes away once the organisation has room again", async () => {
  open();
  await send(status());
  await screen.findByRole("status");

  await send(status({ runningOut: false, since: null }));

  await vi.waitFor(() => {
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

it("stays quiet about another organisation, and in Personal", async () => {
  open();
  await send(status({ orgId: CONTOSO }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("shows nothing in Personal", async () => {
  open(null);
  await send(status());

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("keeps a dismissed banner away until a newer alert opens", async () => {
  open();
  await send(status());
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  await send(status({ runningOut: false, since: null }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  await send(status({ since: "2026-12-05T10:00:00.000Z" }));
  expect(await screen.findByRole("status")).toBeInTheDocument();
});

it("reads again the storage shown of an organisation once its storage number moves", async () => {
  const queryClient = open();
  const isStale = (orgId: string) =>
    queryClient.getQueryState(storageOf(orgId))?.isInvalidated;
  await send(status({ storageNumber: 4 }));
  queryClient.setQueryData(storageOf(NORTHWIND_ID), STORAGE);
  queryClient.setQueryData(storageOf(CONTOSO), STORAGE);

  await send(status({ storageNumber: 4, runningOut: false }));
  expect(isStale(NORTHWIND_ID)).toBe(false);

  await send(status({ storageNumber: 5 }));
  await vi.waitFor(() => {
    expect(isStale(NORTHWIND_ID)).toBe(true);
  });
  expect(isStale(CONTOSO)).toBe(false);
});

const CONVERSATIONS_GO = {
  subject: "conversations",
  bytes: 1_400_000_000,
  effectiveAt: "2027-01-06T09:00:00.000Z",
};

const LIMIT_COMES = {
  subject: "total",
  bytes: 3_000_000_000,
  effectiveAt: "2027-01-04T09:00:00.000Z",
};

function movedOf(
  kind: MoveStatuses["moves"][number]["kind"],
  id: string,
): MoveStatuses["moves"][number] {
  return {
    kind,
    id,
    name: id,
    bytes: 6_000_000,
    taskId: null,
    taskTitle: null,
    organisationId: NORTHWIND_ID,
    state: "moved",
    reason: null,
    leavesAt: null,
  };
}

it.each(["owner", "admin", "member"] as const)(
  "tells %s what a waiting deletion takes and when",
  async (role) => {
    open({ ...NORTHWIND, account: { ...NORTHWIND.account, role } });
    await send(
      status({ runningOut: false, since: null, pending: [CONVERSATIONS_GO] }),
    );

    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent(
      "The server of Northwind deletes 1.4 GB of conversations on 6 January. What is on this Mac stays.",
    );
    expect(
      screen.queryByRole("button", { name: "Bring mine back" }),
    ).not.toBeInTheDocument();
  },
);

it("offers to bring back one's own that only the server has, of the kind it deletes", async () => {
  host.onlyOnServer.mockResolvedValue({
    moves: [
      movedOf("conversations", "one"),
      movedOf("conversations", "two"),
      movedOf("archived-documents", "three"),
    ],
  });
  open();
  await send(status({ pending: [CONVERSATIONS_GO] }));

  await vi.waitFor(() => {
    expect(screen.getByRole("status")).toHaveTextContent(
      "2 items of yours, 12 MB, are kept only there and may be among them. Bring them back to keep them.",
    );
  });
  fireEvent.click(screen.getByRole("button", { name: "Bring mine back" }));

  await vi.waitFor(() => {
    expect(host.bringBack).toHaveBeenCalledWith({
      items: [
        { kind: "conversations", id: "one" },
        { kind: "conversations", id: "two" },
      ],
    });
  });
});

function dismiss(): void {
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
}

it("shows one at a time: the first deletion, the next once dismissed, then the lack of room", async () => {
  open();
  await send(status({ pending: [CONVERSATIONS_GO, LIMIT_COMES] }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "The server of Northwind deletes the oldest 3 GB it keeps on 4 January.",
  );
  dismiss();
  expect(screen.getByRole("status")).toHaveTextContent(
    "deletes 1.4 GB of conversations on 6 January",
  );
  dismiss();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Northwind is running out of storage.",
  );
  dismiss();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("says a dismissed deletion again once it is set for a later day", async () => {
  open();
  await send(status({ runningOut: false, pending: [CONVERSATIONS_GO] }));
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  await send(
    status({
      runningOut: false,
      pending: [
        { ...CONVERSATIONS_GO, effectiveAt: "2027-01-09T09:00:00.000Z" },
      ],
    }),
  );

  expect(await screen.findByRole("status")).toHaveTextContent("on 9 January");
});

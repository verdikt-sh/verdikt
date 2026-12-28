import type { SyncStatus } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { seedCurrentConnection } from "~/__tests__/current-connection";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { UploadCardContainer } from "~/features/settings/upload-card.container";
import { syncStatusQuery } from "~/lib/host-queries";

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
  copiesConversations: true,
  deletesConversations: true,
  membersReadInsights: true,
} as const;

const UPLOADING: SyncStatus = {
  state: "uploading",
  again: false,
  tasks: { sent: 25, total: 65 },
  documents: { sent: 90, total: 236 },
  percent: 38,
};

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => new Promise(() => undefined) },
    preference: { get: () => new Promise(() => undefined) },
    sync: { status: () => new Promise(() => undefined) },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

function mount(status: SyncStatus, connection: typeof CONNECTION | null) {
  const queryClient = new QueryClient();
  seedCurrentConnection(queryClient, connection);
  queryClient.setQueryData(syncStatusQuery().queryKey, {
    orgId: connection?.orgId ?? null,
    status,
    unsent: { count: 0, waiting: 0, version: 0, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored: null,
    pulled: 0,
    next: 1,
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <UploadCardContainer />
    </QueryClientProvider>,
  );
}

it("shows the upload while it runs", () => {
  mount(UPLOADING, CONNECTION);

  expect(screen.getByRole("status", { name: "Uploading" })).toHaveTextContent(
    "Uploading your work to Northwind38%",
  );
});

it.each<SyncStatus>([
  { state: "synced" },
  { state: "offline", waiting: 2, lastSyncedAt: null },
  { state: "paused", waiting: 2 },
])("shows nothing while the sync is %o", (status) => {
  const { container } = mount(status, CONNECTION);

  expect(container).toBeEmptyDOMElement();
});

it("shows nothing once the server is gone", () => {
  const { container } = mount(UPLOADING, null);

  expect(container).toBeEmptyDOMElement();
});

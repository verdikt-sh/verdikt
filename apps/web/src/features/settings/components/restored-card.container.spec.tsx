import type { SyncRestored } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { seedCurrentConnection } from "~/__tests__/current-connection";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { RestoredCardContainer } from "~/features/settings/restored-card.container";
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

const RESTORED = { orgId: NORTHWIND_ID, at: "2026-12-28T09:00:00.000Z" };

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

function mount(restored: SyncRestored | null) {
  const queryClient = new QueryClient();
  seedCurrentConnection(queryClient, CONNECTION);
  queryClient.setQueryData(syncStatusQuery().queryKey, {
    orgId: NORTHWIND_ID,
    status: { state: "synced" },
    unsent: { count: 0, waiting: 0, version: 0, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored,
    pulled: 0,
    next: 1,
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <RestoredCardContainer />
    </QueryClientProvider>,
  );
}

it("says that the server was restored, and that a colleague's work may be missing", () => {
  mount(RESTORED);

  expect(
    screen.getByRole("note", { name: "Northwind was restored from a backup" }),
  ).toHaveTextContent(
    "this device sent its work again. A colleague's work since the backup may be missing until they open Verdikt.",
  );
});

it.each([null, { ...RESTORED, orgId: "0193f5a0-7c1e-7a00-8000-0000000000ff" }])(
  "says nothing of %o",
  (restored) => {
    const { container } = mount(restored);

    expect(container).toBeEmptyDOMElement();
  },
);

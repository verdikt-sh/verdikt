import type { InsightsStorageStatuses, ServerConnection } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { seedCurrentConnection } from "~/__tests__/current-connection";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { useInsightsEntry } from "~/features/sidebar/hooks/use-insights-entry";
import { orpc } from "~/lib/host";

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => new Promise(() => undefined) },
    preference: { get: () => new Promise(() => undefined) },
    insights: { watchStorageStatus: () => new Promise(() => undefined) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

function entryOf(
  role: ServerConnection["account"]["role"] | null,
  runningOut = false,
) {
  const queryClient = new QueryClient();
  seedCurrentConnection(
    queryClient,
    role === null
      ? null
      : {
          orgId: NORTHWIND_ID,
          organisation: { name: "Northwind" },
          server: {
            origin: "https://verdikt.northwind.dev",
            host: "verdikt.northwind.dev",
          },
          account: { email: "alex@northwind.dev", role, name: null },
          link: "reachable",
          incompatibility: null,
          copiesConversations: false,
          deletesConversations: false,
          membersReadInsights: false,
        },
  );
  queryClient.setQueryData<InsightsStorageStatuses>(
    orpc.insights.watchStorageStatus.key(),
    {
      organisations: [{ orgId: NORTHWIND_ID, runningOut, storageNumber: 1 }],
      next: 1,
    } as InsightsStorageStatuses,
  );
  return renderHook(() => useInsightsEntry(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  }).result.current;
}

it.each(["owner", "admin", "member", null] as const)(
  "offers Insights to everyone, here a role of %s",
  (role) => {
    expect(entryOf(role)).toEqual({ runningOut: false });
  },
);

it.each([
  ["owner", true],
  ["admin", true],
  ["member", false],
] as const)(
  "tells an %s that the organisation runs out of storage: %s",
  (role, told) => {
    expect(entryOf(role, true)).toEqual({ runningOut: told });
  },
);

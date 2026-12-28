import type { Server, ServerConnection } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useCurrentConnection } from "~/hooks/use-current-connection";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";

const host = vi.hoisted(() => ({
  server: vi.fn<() => Promise<Server>>(),
  current: vi.fn<() => string | null>(),
}));

function connectionTo(orgId: string, name: string): ServerConnection {
  return {
    orgId,
    organisation: { name },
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
  };
}

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    server: { get: () => host.server() },
    preference: {
      get: () =>
        Promise.resolve({
          theme: "system",
          lightTheme: "light",
          darkTheme: "dark",
          firstLaunch: "done",
          lastRepo: null,
          model: "opus",
          effort: "high",
          permissionMode: "own",
          fastMode: false,
          agent: null,
          defaultAgent: null,
          agentChoices: {},
          notifyReplyFinished: true,
          notifyNeedsYou: true,
          notifyFlows: true,
          notifyComments: true,
          notifyStorage: true,
          notificationSound: true,
          reportWriter: "agent",
          reportPostsWithGh: true,
          reportAttachesActions: true,
          shortcuts: {},
          currentOrganisation: host.current(),
        }),
    },
  });
});

beforeEach(() => {
  host.server.mockReset();
  host.current.mockReset();
});

function renderConnection() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(() => useCurrentConnection(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

it("is pending while the host has not answered", () => {
  host.server.mockReturnValue(new Promise(() => undefined));
  host.current.mockReturnValue(NORTHWIND);

  const { result } = renderConnection();

  expect(result.current).toEqual({
    orgId: null,
    connection: null,
    isPending: true,
  });
});

it("is the connection of the current organisation among the connected ones", async () => {
  host.server.mockResolvedValue({
    connections: [
      connectionTo(CONTOSO, "Contoso"),
      connectionTo(NORTHWIND, "Northwind"),
    ],
    shown: NORTHWIND,
  });
  host.current.mockReturnValue(NORTHWIND);

  const { result } = renderConnection();

  await waitFor(() => {
    expect(result.current.isPending).toBe(false);
  });
  expect(result.current.connection?.organisation.name).toBe("Northwind");
});

it("is none while the app is Personal, even with an organisation connected", async () => {
  host.server.mockResolvedValue({
    connections: [connectionTo(NORTHWIND, "Northwind")],
    shown: null,
  });
  host.current.mockReturnValue(null);

  const { result } = renderConnection();

  await waitFor(() => {
    expect(result.current.isPending).toBe(false);
  });
  expect(result.current.connection).toBeNull();
});

it("falls back to Personal, as the host does, once the connection is gone", async () => {
  host.server.mockResolvedValue({ connections: [], shown: null });
  host.current.mockReturnValue(NORTHWIND);

  const { result } = renderConnection();

  await waitFor(() => {
    expect(result.current.isPending).toBe(false);
  });
  expect(result.current).toMatchObject({ orgId: null, connection: null });
});

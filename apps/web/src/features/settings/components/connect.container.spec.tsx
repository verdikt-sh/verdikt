import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID } from "~/__tests__/server-state";
import { ConnectContainer } from "~/features/settings/connect.container";

const host = vi.hoisted(() => ({
  connect: vi.fn<(input: unknown) => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: {
      get: () => Promise.resolve({ connections: [] }),
      connect: (input: unknown) => host.connect(input),
    },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: null }),
      set: (input: unknown) => host.setPreference(input),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
  };
});

beforeEach(() => {
  host.connect.mockReset();
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
});

function connectWith(onConnected: () => void): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ConnectContainer onConnected={onConnected} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Server"), {
    target: { value: "verdikt.northwind.dev" },
  });
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "alex@northwind.dev" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "secret" },
  });
  fireEvent.submit(
    screen.getByRole("form", { name: "Connect with an existing account" }),
  );
}

it("shows the organisation it joined, then hands over", async () => {
  host.connect.mockResolvedValue({ orgId: NORTHWIND_ID });
  const onConnected = vi.fn<() => void>();

  connectWith(onConnected);

  await waitFor(() => {
    expect(onConnected).toHaveBeenCalledOnce();
  });
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("stays on the form when the server refuses", async () => {
  host.connect.mockRejectedValue(new Error("refused"));
  const onConnected = vi.fn<() => void>();

  connectWith(onConnected);

  expect(
    await screen.findByRole("button", { name: "Try again" }),
  ).toBeEnabled();
  expect(host.connect).toHaveBeenCalledOnce();
  expect(onConnected).not.toHaveBeenCalled();
});

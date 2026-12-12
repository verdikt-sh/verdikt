import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { SHOWING_NORTHWIND, serverWith } from "~/__tests__/server-state";
import { OrganizationContainer } from "~/features/settings/organization.container";

const CONNECTION = {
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
};

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  disconnect: vi.fn<() => Promise<unknown>>(),
  syncStatus: vi.fn<() => Promise<unknown>>(),
  notify: vi.fn(),
  never: () => new Promise(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { never } = host;
  const client = {
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND), set: never },
    task: { list: never },
    server: {
      get: () => host.get(),
      check: () => Promise.resolve(null),
      connect: never,
      listDevices: () => Promise.resolve({ devices: [] }),
      signOutDevice: never,
      listMembers: never,
      removeMember: never,
    },
    sync: {
      mode: () => Promise.resolve({ mode: "organisation" }),
      status: () => host.syncStatus(),
      disconnect: () => host.disconnect(),
    },
    export: { run: never, reveal: never },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

beforeEach(() => {
  host.get.mockReset();
  host.get.mockResolvedValue(serverWith(CONNECTION));
  host.disconnect.mockReset();
  host.syncStatus.mockReset();
  host.syncStatus.mockResolvedValue({ status: { state: "synced" }, next: 1 });
  host.notify.mockReset();
});

function openOrganization(): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <OrganizationContainer upload={null} setUp={null} />
    </QueryClientProvider>,
  );
}

async function askToDisconnect(): Promise<HTMLElement> {
  openOrganization();
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
  return screen.getByRole("dialog");
}

it.each([
  { state: "synced", connection: CONNECTION, status: { state: "synced" } },
  { state: "uploading", connection: CONNECTION, status: UPLOADING },
  {
    state: "paused",
    connection: {
      ...CONNECTION,
      incompatibility: {
        outdated: "server",
        version: "0.0.9",
        neededVersion: "0.1.0",
      },
    },
    status: { state: "paused", waiting: 3 },
  },
  {
    state: "unreachable",
    connection: { ...CONNECTION, link: "unreachable" },
    status: { state: "offline", waiting: 3, lastSyncedAt: null },
  },
])(
  "offers Disconnect at the bottom of the page while $state",
  async ({ connection, status }) => {
    host.get.mockResolvedValue(serverWith(connection));
    host.syncStatus.mockResolvedValue({ status, next: 1 });
    openOrganization();

    const card = await screen.findByRole("group", { name: "Disconnect" });

    expect(screen.getAllByRole("group").at(-1)).toBe(card);
  },
);

it("gives the tasks back to Personal on ⌘↵, closes the dialog, says so and stays on the page", async () => {
  host.disconnect.mockImplementation(() => {
    host.get.mockResolvedValue(serverWith(null));
    return Promise.resolve(null);
  });
  const dialog = await askToDisconnect();

  fireEvent.keyDown(dialog, { key: "Enter", metaKey: true });

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SYNC.DISCONNECTED");
  });
  expect(host.disconnect).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Connect with an existing account" }),
  ).toBeInTheDocument();
});

it("says in the dialog what comes back to Personal and what leaves this device", async () => {
  const dialog = await askToDisconnect();

  expect(dialog).toHaveTextContent(
    "Your tasks in Northwind come back to Personal. Tasks and documents of other members are removed from this device.",
  );
});

it("holds the dialog while the host disconnects", async () => {
  host.disconnect.mockReturnValue(new Promise(() => undefined));
  await askToDisconnect();

  fireEvent.click(screen.getByRole("button", { name: /^Disconnect/u }));

  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("closes the dialog and says what failed when the host cannot disconnect", async () => {
  host.disconnect.mockRejectedValue(new Error("the keychain failed"));
  await askToDisconnect();

  fireEvent.click(screen.getByRole("button", { name: /^Disconnect/u }));

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Disconnect" })).toBeInTheDocument();
});

it("asks nothing of the host when the dialog is cancelled", async () => {
  await askToDisconnect();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.disconnect).not.toHaveBeenCalled();
});

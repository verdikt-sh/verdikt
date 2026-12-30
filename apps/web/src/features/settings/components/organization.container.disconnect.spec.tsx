import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { renderAt } from "~/__tests__/render-at";
import {
  NORTHWIND_ID,
  SHOWING_NORTHWIND,
  serverWith,
} from "~/__tests__/server-state";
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
  copiesConversations: true,
};

const UPLOADING = {
  state: "uploading",
  again: false,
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
  const { fakeHost } = await import("~/__tests__/fake-host");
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
  return fakeHost(client as never);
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
  host.syncStatus.mockResolvedValue({
    orgId: NORTHWIND_ID,
    status: { state: "synced" },
    next: 1,
  });
  host.notify.mockReset();
});

function openOrganization(): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  renderAt({
    path: "/settings/organizations/$orgId",
    at: `/settings/organizations/${NORTHWIND_ID}`,
    queryClient,
    screen: (
      <OrganizationContainer orgId={NORTHWIND_ID} uploadWhenShown={null} />
    ),
    others: { "/settings/organizations": <h1>Organizations</h1> },
  });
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
    host.syncStatus.mockResolvedValue({ orgId: NORTHWIND_ID, status, next: 1 });
    openOrganization();

    const last = await screen.findByRole("region", { name: "Join or leave" });

    expect(screen.getAllByRole("region").at(-1)).toBe(last);
    expect(
      within(last).getByRole("button", { name: "Disconnect" }),
    ).toBeEnabled();
  },
);

it("gives the tasks back to Personal on ⌘↵, closes the dialog, says so and opens the list of organizations", async () => {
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
    await screen.findByRole("heading", { name: "Organizations" }),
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
  expect(screen.getByRole("button", { name: "Disconnect" })).toBeEnabled();
});

it("asks nothing of the host when the dialog is cancelled", async () => {
  await askToDisconnect();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.disconnect).not.toHaveBeenCalled();
});

it("disconnects an organisation that is not shown, counting what it has not sent from the others the host lists", async () => {
  host.get.mockResolvedValue(serverWith(CONNECTION, null));
  host.syncStatus.mockResolvedValue({
    orgId: null,
    status: { state: "solo" },
    unsentElsewhere: [{ orgId: NORTHWIND_ID, count: 4 }],
    next: 1,
  });
  host.disconnect.mockResolvedValue(null);
  const dialog = await askToDisconnect();

  await waitFor(() => {
    expect(dialog).toHaveTextContent("4 changes are not on the server yet.");
  });
  fireEvent.click(within(dialog).getByRole("button", { name: /^Disconnect/u }));

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SYNC.DISCONNECTED");
  });
});

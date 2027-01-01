import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { storageChoices } from "~/__tests__/device-storage";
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
  disconnect: vi.fn<(input: unknown) => Promise<unknown>>(),
  moves: vi.fn<() => Promise<unknown>>(),
  bringBack: vi.fn<(input: unknown) => Promise<unknown>>(),
  notBack: vi.fn<(what: unknown) => void>(),
  syncStatus: vi.fn<() => Promise<unknown>>(),
  notify: vi.fn(),
  never: () => new Promise(() => undefined),
}));

vi.mock("~/lib/brought-back", () => ({
  notifyNotBack: (what: unknown) => {
    host.notBack(what);
  },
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
      disconnect: (input: unknown) => host.disconnect(input),
    },
    deviceStorage: {
      choices: () => Promise.resolve(storageChoices()),
      onlyOnServer: () => host.moves(),
      bringBack: (input: unknown) => host.bringBack(input),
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
  host.bringBack.mockReset();
  host.notBack.mockReset();
  host.moves.mockReset();
  host.moves.mockResolvedValue({ moves: [] });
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
    path: "/settings/organization",
    queryClient,
    screen: <OrganizationContainer upload={null} />,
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
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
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

describe("while conversations are only on the server", () => {
  const MOVED = {
    kind: "conversations",
    id: "session-1",
    name: "Fix the login",
    bytes: 12_000_000,
    taskId: "task-1",
    taskTitle: "Fix the login",
    organisationId: NORTHWIND_ID,
    state: "moved",
    reason: null,
    leavesAt: null,
  };

  beforeEach(() => {
    host.disconnect.mockResolvedValue(null);
    host.moves.mockResolvedValue({
      moves: [MOVED],
    });
  });

  it("offers to bring them back first, then disconnects as usual", async () => {
    host.bringBack.mockImplementation(() => {
      host.moves.mockResolvedValue({ moves: [] });
      return Promise.resolve({
        bytes: 12_000_000,
        count: 1,
        missing: ["tool-results/call-1.txt"],
        stayed: [],
      });
    });
    const dialog = await askToDisconnect();

    const back = await within(dialog).findByRole("button", {
      name: "Bring back first",
    });
    expect(dialog).toHaveTextContent(
      "1 item, 12 MB, is kept only on the server of Northwind",
    );
    fireEvent.click(back);

    await waitFor(() => {
      expect(
        within(dialog).getByRole("button", { name: /^Disconnect/u }),
      ).toBeEnabled();
    });
    expect(host.bringBack).toHaveBeenCalledExactlyOnceWith({
      items: [{ kind: "conversations", id: "session-1" }],
    });
    expect(host.notBack).toHaveBeenCalledExactlyOnceWith({
      missing: ["tool-results/call-1.txt"],
      stayed: [],
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Disconnect/u }),
    );
    await waitFor(() => {
      expect(host.disconnect).toHaveBeenCalledExactlyOnceWith({
        orgId: NORTHWIND_ID,
        leavesBehind: false,
      });
    });
  });

  it("leaves them there only when the button says so", async () => {
    const dialog = await askToDisconnect();

    fireEvent.click(
      await within(dialog).findByRole("button", {
        name: /^Leave them and disconnect/u,
      }),
    );

    await waitFor(() => {
      expect(host.disconnect).toHaveBeenCalledExactlyOnceWith({
        orgId: NORTHWIND_ID,
        leavesBehind: true,
      });
    });
  });

  it("says that nothing can be brought back while the server is out of reach", async () => {
    host.get.mockResolvedValue(
      serverWith({ ...CONNECTION, link: "unreachable" }),
    );
    const dialog = await askToDisconnect();

    await waitFor(() => {
      expect(dialog).toHaveTextContent(
        "The server can't be reached, so nothing can be brought back now.",
      );
    });
    expect(
      within(dialog).queryByRole("button", { name: "Bring back first" }),
    ).not.toBeInTheDocument();
  });
});

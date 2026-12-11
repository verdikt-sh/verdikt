import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID, serverWith } from "~/__tests__/server-state";
import { OrganizationContainer } from "~/features/settings/organization.container";
import { orpc } from "~/lib/host";
import { notify, notifyWithAction } from "~/lib/notify";

const ANNOUNCED = "Connecting shares what is already on this device";

const host = vi.hoisted(() => ({
  run: vi.fn<() => Promise<unknown>>(),
  reveal: vi.fn<(input: unknown) => Promise<unknown>>(),
  get: vi.fn<() => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
  never: () => new Promise(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { never } = host;
  const client = {
    server: {
      get: () => host.get(),
      check: () => Promise.resolve(null),
      connect: never,
      listDevices: never,
      signOutDevice: never,
      listMembers: never,
      removeMember: never,
      createInvitationLink: never,
      createResetLink: never,
      resetMemberPassword: never,
      revokeAccessLink: never,
    },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: null }),
      set: (input: unknown) => host.setPreference(input),
    },
    sync: {
      mode: () => Promise.resolve("solo"),
      status: () => Promise.resolve({ status: { state: "solo" }, next: 1 }),
      disconnect: never,
    },
    export: {
      run: () => host.run(),
      reveal: (input: unknown) => host.reveal(input),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  const shown = vi.fn();
  return {
    notify: shown,
    notifyWithAction: vi.fn(),
    notifyFailure: failureNoticeOn(shown),
  };
});

beforeEach(() => {
  host.run.mockReset();
  host.get.mockReset();
  host.get.mockResolvedValue({ connections: [] });
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
  host.reveal.mockReset();
  vi.mocked(notify).mockReset();
  vi.mocked(notifyWithAction).mockReset();
});

function openOrganization(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <OrganizationContainer upload={null} setUp={<p>Set up slot</p>} />
    </QueryClientProvider>,
  );
  return queryClient;
}

it("says this device holds the only copy, above the Connect form", async () => {
  openOrganization();

  const notice = await screen.findByRole("note", {
    name: "The only copy of your work is on this device.",
  });
  expect(
    notice.compareDocumentPosition(
      screen.getByRole("heading", { name: "Connect with an existing account" }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("offers to set up a new organization below the Connect form", async () => {
  openOrganization();

  const connect = await screen.findByRole("heading", {
    name: "Connect with an existing account",
  });
  expect(
    connect.compareDocumentPosition(screen.getByText("Set up slot")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("announces nothing of what is on this device, since connecting shares no Personal task", async () => {
  openOrganization();

  expect(
    await screen.findByRole("heading", {
      name: "Connect with an existing account",
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("note", { name: ANNOUNCED }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByText(/go to the server and become visible/u),
  ).not.toBeInTheDocument();
});

it("exports a copy from the notice, then shows it in Finder from the toast", async () => {
  const name = "verdikt-export-2026-11-13.zip";
  const written = Promise.withResolvers<unknown>();
  host.run.mockReturnValue(written.promise);
  host.reveal.mockResolvedValue(null);
  openOrganization();

  const button = await screen.findByRole("button", { name: "Export a copy" });
  fireEvent.click(button);
  await waitFor(() => {
    expect(button).toBeDisabled();
  });
  written.resolve({ name, shownPath: `~/Downloads/${name}` });

  await waitFor(() => {
    expect(notifyWithAction).toHaveBeenCalledWith("EXPORT.DONE", {
      values: { file: `~/Downloads/${name}` },
      onAction: expect.any(Function),
    });
  });
  expect(button).toBeEnabled();
  vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();
  await waitFor(() => {
    expect(host.reveal).toHaveBeenCalledWith({ name });
  });
});

it("says an export failed by its code", async () => {
  host.run.mockRejectedValue(new Error("the disk failed"));
  openOrganization();

  fireEvent.click(await screen.findByRole("button", { name: "Export a copy" }));

  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(notifyWithAction).not.toHaveBeenCalled();
});

it("in Personal, lists the organizations above the Connect form and opens one in place", async () => {
  host.get.mockResolvedValue(
    serverWith(
      {
        organisation: { name: "Northwind" },
        server: {
          origin: "https://verdikt.northwind.dev",
          host: "verdikt.northwind.dev",
        },
      },
      null,
    ),
  );
  openOrganization();

  const organizations = await screen.findByRole("region", {
    name: "Your organizations",
  });
  expect(organizations).toHaveTextContent("verdikt.northwind.dev");
  expect(
    screen.getByRole("form", { name: "Connect with an existing account" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Disconnect" }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Open Northwind" }));

  await waitFor(() => {
    expect(host.setPreference).toHaveBeenCalledWith({
      name: "currentOrganisation",
      value: NORTHWIND_ID,
    });
  });
});

it("in Personal, shows an organization being left as Leaving…, with nothing to open", async () => {
  host.get.mockResolvedValue(
    serverWith(
      {
        organisation: { name: "Northwind" },
        server: {
          origin: "https://verdikt.northwind.dev",
          host: "verdikt.northwind.dev",
        },
      },
      null,
    ),
  );
  const queryClient = openOrganization();
  void queryClient
    .getMutationCache()
    .build(queryClient, {
      mutationKey: orpc.sync.disconnect.mutationKey(),
      mutationFn: host.never,
    })
    .execute(NORTHWIND_ID);

  const organizations = await screen.findByRole("region", {
    name: "Your organizations",
  });

  await waitFor(() => {
    expect(organizations).toHaveTextContent("Leaving…");
  });
  expect(organizations).not.toHaveTextContent("verdikt.northwind.dev");
  expect(screen.getByRole("button", { name: "Open Northwind" })).toBeDisabled();
});

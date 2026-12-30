import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { renderAt } from "~/__tests__/render-at";
import { NORTHWIND_ID, serverWith } from "~/__tests__/server-state";
import { OrganizationsContainer } from "~/features/settings/organizations.container";
import { orpc } from "~/lib/host";
import { notify, notifyWithAction } from "~/lib/notify";

const host = vi.hoisted(() => ({
  run: vi.fn<() => Promise<unknown>>(),
  reveal: vi.fn<(input: unknown) => Promise<unknown>>(),
  get: vi.fn<() => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
  never: () => new Promise(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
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
  return fakeHost(client as never);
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

function openOrganizations(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  renderAt({
    path: "/settings/organizations",
    queryClient,
    screen: <OrganizationsContainer />,
  });
  return queryClient;
}

it("offers to sign in, then to use a link, then says this device holds the only copy", async () => {
  openOrganizations();

  await screen.findByRole("region", { name: "Sign in" });
  expect(
    screen
      .getAllByRole("heading", { level: 2 })
      .map(({ textContent }) => textContent),
  ).toEqual(["Sign in", "Use a link", "Until then"]);
  expect(screen.getByRole("region", { name: "Until then" })).toHaveTextContent(
    "The only copy of your work is on this device",
  );
});

it("exports a copy, then shows it in Finder from the toast", async () => {
  const name = "verdikt-export-2026-11-13.zip";
  const written = Promise.withResolvers<unknown>();
  host.run.mockReturnValue(written.promise);
  host.reveal.mockResolvedValue(null);
  openOrganizations();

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
  openOrganizations();

  fireEvent.click(await screen.findByRole("button", { name: "Export a copy" }));

  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(notifyWithAction).not.toHaveBeenCalled();
});

it("lists the organizations above the sign-in form, each a link to its page that leaves the organisation shown as it is", async () => {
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
  openOrganizations();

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

  const open = screen.getByRole("link", { name: "Open Northwind" });
  expect(open).toHaveAttribute(
    "href",
    `/settings/organizations/${NORTHWIND_ID}`,
  );
  expect(host.setPreference).not.toHaveBeenCalled();
});

it("shows an organization being left as Leaving…, with nothing to open", async () => {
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
  const queryClient = openOrganizations();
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
